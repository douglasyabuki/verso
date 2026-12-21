import { createHmac, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client } from "pg";

import { PrismaClient } from "@/lib/generated/prisma/client";

export type TestDatabase = {
  db: { exec: (sql: string) => Promise<unknown> };
  prisma: PrismaClient;
  /** SQL statements issued through Prisma since the last `take()`. */
  queries: { take(): string[] };
  /** An independent connection when the test runs on real PostgreSQL. */
  control?: Client;
  /** Apply the migrations that `startTestDatabase({ before })` held back. */
  migrate(): Promise<void>;
  /** Connections of this database's Prisma client waiting on a lock, on real PostgreSQL. */
  lockWaiters?(): Promise<number>;
  close(): Promise<void>;
};

/** Start an isolated in-process Postgres with every checked-in migration applied,
 * and install its client as the server singleton used by `getPrisma()`.
 * With `VERSO_TEST_POSTGRES_URL` set, use a fresh schema of that disposable
 * loopback PostgreSQL database instead.
 * @param options `before`: hold back this migration and later ones until `migrate()`.
 * @returns {Promise<TestDatabase>} Raw handle, Prisma client, and cleanup.
 * @example const database = await startTestDatabase(); afterAll(() => database.close())
 */
export async function startTestDatabase(
  options: { before?: string } = {},
): Promise<TestDatabase> {
  const root = path.resolve("prisma/migrations");
  const migrations = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const read = (names: string[]) =>
    Promise.all(
      names.map((name) =>
        readFile(path.join(root, name, "migration.sql"), "utf8"),
      ),
    );
  const held = options.before
    ? migrations.filter((name) => name >= options.before!)
    : [];
  if (options.before && held.length === 0)
    throw new Error(`No migration at or after ${options.before}.`);
  const statements = await read(
    migrations.slice(0, migrations.length - held.length),
  );
  let pending = held;
  const migrateWith = (exec: (sql: string) => Promise<unknown>) => async () => {
    const sql = await read(pending);
    pending = [];
    for (const statement of sql) await exec(statement);
  };
  const isolatedUrl = process.env.VERSO_TEST_POSTGRES_URL;
  if (isolatedUrl) {
    const url = new URL(isolatedUrl);
    if (
      url.hostname !== "127.0.0.1" ||
      !url.pathname.startsWith("/verso_test_")
    )
      throw new Error("Use a disposable loopback database named verso_test_…");
    const schema = `verso_test_${randomUUID().replaceAll("-", "")}`;
    const control = new Client({ connectionString: isolatedUrl });
    await control.connect();
    try {
      await control.query(
        `CREATE SCHEMA ${schema}; SET search_path TO ${schema}`,
      );
      for (const sql of statements) await control.query(sql);
      const exec = (sql: string) => control.query(sql);
      return attachTestClient(
        new PrismaPg(
          {
            connectionString: isolatedUrl,
            max: 6,
            // The application name tells this file's connections apart from
            // other test files sharing the database.
            options: `-c search_path=${schema} -c application_name=${schema}`,
          },
          { schema },
        ),
        { exec },
        async () => {
          await control.query(`DROP SCHEMA ${schema} CASCADE`);
          await control.end();
        },
        {
          control,
          migrate: migrateWith(exec),
          async lockWaiters() {
            await control.query("SELECT pg_stat_clear_snapshot()");
            const { rows } = await control.query<{ n: number }>(
              "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
              [schema],
            );
            return rows[0].n;
          },
        },
      );
    } catch (error) {
      await control.end();
      throw error;
    }
  }
  const db = await PGlite.create();
  for (const sql of statements) await db.exec(sql);
  const server = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1" });
  await server.start();
  return attachTestClient(
    new PrismaPg({
      connectionString: `postgresql://postgres@${server.getServerConn()}/postgres`,
      max: 1,
    }),
    db,
    async () => {
      await server.stop();
      await db.close();
    },
    { migrate: migrateWith((sql) => db.exec(sql)) },
  );
}

function attachTestClient(
  adapter: PrismaPg,
  db: TestDatabase["db"],
  close: () => Promise<void>,
  extra: Pick<TestDatabase, "control" | "migrate" | "lockWaiters">,
): TestDatabase {
  const prisma = new PrismaClient({
    adapter,
    log: [{ emit: "event", level: "query" }],
  });
  let log: string[] = [];
  prisma.$on("query", (event) => log.push(event.query));
  const global = globalThis as { versoPrisma?: PrismaClient };
  global.versoPrisma = prisma;
  return {
    db,
    ...extra,
    prisma,
    queries: {
      take() {
        const taken = log;
        log = [];
        return taken;
      },
    },
    async close() {
      await prisma.$disconnect();
      await close();
      if (global.versoPrisma === prisma) delete global.versoPrisma;
    },
  };
}

/** Run account operations in the order their owner-lock requests queue.
 * On real PostgreSQL, a separate connection holds the owner's row lock while
 * each operation starts and waits behind it, then releases them together, so
 * every later operation commits against what the earlier ones wrote. PGlite
 * has one connection, so there the operations simply run one after another.
 * @param database Test database.
 * @param userId Owner whose row the operations lock.
 * @param operations Operations in queue order.
 * @returns {Promise<PromiseSettledResult<unknown>[]>} Each operation's outcome.
 * @example const [deleted, shared] = await queueBehindOwner(database, user, [del, share])
 */
export async function queueBehindOwner(
  database: TestDatabase,
  userId: string,
  operations: (() => Promise<unknown>)[],
): Promise<PromiseSettledResult<unknown>[]> {
  const { control, lockWaiters } = database;
  if (!control || !lockWaiters) {
    const results: PromiseSettledResult<unknown>[] = [];
    for (const operation of operations)
      results.push(
        await operation().then(
          (value) => ({ status: "fulfilled" as const, value }),
          (reason: unknown) => ({ status: "rejected" as const, reason }),
        ),
      );
    return results;
  }
  await control.query("BEGIN");
  const started: Promise<unknown>[] = [];
  try {
    await control.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [
      userId,
    ]);
    for (const operation of operations) {
      started.push(operation());
      const queued = started.length;
      const deadline = Date.now() + 6000;
      while ((await lockWaiters()) < queued) {
        if (Date.now() > deadline)
          throw new Error(`Operation ${queued} never queued behind the lock.`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
  } finally {
    await control.query("ROLLBACK");
  }
  return Promise.allSettled(started);
}

/** Create a user row the way Better Auth would after a provider sign-in.
 * @param prisma Test client.
 * @param id Opaque user ID.
 * @returns {Promise<string>} The created user ID.
 * @example const userId = await createUser(database.prisma, "user-a")
 */
export async function createUser(
  prisma: PrismaClient,
  id: string,
): Promise<string> {
  await prisma.user.create({
    data: { id, name: id, email: `${id}@example.test` },
  });
  return id;
}

/** Insert a Better Auth database session and build its signed cookie.
 * Requires BETTER_AUTH_SECRET to be set before calling.
 * @param prisma Test client.
 * @param userId Owner.
 * @param expiresAt Session expiry, default one day ahead.
 * @returns Session ID (for the session-binding header) and Cookie header value.
 * @example const { sessionId, cookie } = await createSession(prisma, userId)
 */
export async function createSession(
  prisma: PrismaClient,
  userId: string,
  expiresAt = new Date(Date.now() + 86_400_000),
): Promise<{ sessionId: string; cookie: string }> {
  const sessionId = randomUUID();
  const token = randomUUID();
  await prisma.session.create({
    data: { id: sessionId, userId, token, expiresAt },
  });
  const signature = createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
    .update(token)
    .digest("base64");
  return {
    sessionId,
    cookie: `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`,
  };
}
