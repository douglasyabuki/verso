/** Isolated in-process Postgres for account end-to-end tests. Applies the
 * checked-in migrations to a fresh in-memory database, serves it over the
 * Postgres wire protocol on an OS-assigned loopback port, and prints its
 * connection URL. Never point account tests at shared or hosted data.
 *
 * Usage: node tools/database/accounts-e2e.mjs (started by playwright.accounts.config.ts)
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const db = await PGlite.create();
const root = path.resolve("prisma/migrations");
const migrations = (await readdir(root, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
for (const name of migrations)
  await db.exec(await readFile(path.join(root, name, "migration.sql"), "utf8"));

// All connections share one Postgres session, and the server queues each wire
// message separately. Report an unfinished Parse/Bind/Execute sequence as a
// transaction, so another connection cannot replace its unnamed statement
// before Sync and make it return no rows.
const run = db.execProtocolRawStream.bind(db);
const inTransaction = db.isInTransaction.bind(db);
let unfinished = false;
db.execProtocolRawStream = (message, options) => {
  unfinished = "PBDEC".includes(String.fromCharCode(message[0]));
  return run(message, options);
};
db.isInTransaction = () => unfinished || inTransaction();

const server = new PGLiteSocketServer({
  db,
  port: 0,
  host: "127.0.0.1",
  maxConnections: 20,
});
await server.start();

console.log(
  `Account test database ready: postgresql://postgres@${server.getServerConn()}/postgres`,
);

const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
