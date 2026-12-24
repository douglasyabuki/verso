import { expect, it } from "vitest";

import { sha256Hex } from "@/lib/career/output";
import { importPortable } from "@/lib/career/portable-import";
import { createResume } from "@/lib/career/resumes";
import { BACKUP_FILENAME } from "@/lib/career/version-backup";
import {
  applyVersionDetailChange,
  capturedVersionDetails,
  versionDetailsBytes,
} from "@/lib/career/version-details";
import { openAccountBackend } from "@/stores/career/account-backend";
import { deleteAccountStorage } from "@/stores/career/persistence";
import { previewPdf } from "@/tests/fixtures/pdf";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import { archivedVersion, sizedPdf } from "@/tests/fixtures/versions";
import {
  controllerOwner,
  prepareVersion as prepare,
  setupCareerTests,
  storage,
} from "@/tests/support/browser/career";
import {
  type IncomingVersion,
  VERSION_DETAIL_LIMITS,
  VERSION_LIMITS,
} from "@/types-and-constants/versions";

setupCareerTests();

const bytes = async (blob: unknown) =>
  new Uint8Array(await (blob as Blob).arrayBuffer());

it("moves a guest workspace and its exact versions through a backup, Undo and a workspace-only import", async () => {
  const { document } = showcaseWorkspace();
  const owner = await storage();
  const first = await owner.load(document);
  await owner.captureVersion(await prepare(first, undefined, "Original"));
  const controller = await controllerOwner();
  const original = await owner.listVersions();
  const file = new File([await controller.exportBackup()], BACKUP_FILENAME);
  const imported = await importPortable(
    file,
    "workspace",
    new AbortController().signal,
  );
  if (imported.format !== "verso.backup")
    throw new Error("Expected a backup with versions");
  expect(imported.document).toEqual(document);
  expect(imported.versions).toHaveLength(1);
  expect(original[0].pdfBaseFilename).toBeTruthy();
  expect(imported.versions![0].metadata).toMatchObject({
    capturedAt: original[0].capturedAt,
    pdfBaseFilename: original[0].pdfBaseFilename,
  });

  // A capture after the review changes the outgoing collection, so the
  // reviewed replacement must not commit.
  const reviewed = owner.collections();
  await owner.captureVersion(await prepare(first, undefined, "Later"));
  await expect(
    owner.replace(first, imported.document, "replace", {
      versions: imported.versions,
      collections: await reviewed,
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  const outgoing = await owner.listVersions();
  expect(outgoing).toHaveLength(2);

  const replaced = await owner.replace(first, imported.document, "replace", {
    versions: imported.versions,
    collections: await owner.collections(),
  });
  const adopted = await owner.listVersions();
  expect(replaced.collectionId).not.toBe(first.collectionId);
  expect(adopted).toEqual([
    { ...original[0], collectionId: replaced.collectionId },
  ]);
  expect(await bytes(await owner.versionPart(adopted[0], "pdf"))).toEqual(
    previewPdf("Original"),
  );
  expect(await owner.versionPart(adopted[0], "snapshot")).toBe(
    imported.versions![0].snapshot,
  );
  expect(await owner.collections()).toEqual({
    active: [adopted[0].versionId],
    previous: outgoing.map(({ versionId }) => versionId).sort(),
  });

  // Undo swaps the pairs back, twice, keeping each collection's identity.
  const restored = await owner.replace(replaced);
  expect(restored.collectionId).toBe(first.collectionId);
  expect(await owner.listVersions()).toEqual(outgoing);
  const again = await owner.replace(restored);
  expect(again.collectionId).toBe(replaced.collectionId);
  expect(await owner.listVersions()).toEqual(adopted);

  // A workspace-only import starts empty and discards the superseded copy.
  const workspaceOnly = await owner.replace(again, document, "replace", {
    collections: await owner.collections(),
  });
  expect(await owner.listVersions()).toEqual([]);
  expect(await owner.collections()).toEqual({
    active: [],
    previous: [adopted[0].versionId],
  });
  await owner.replace(workspaceOnly);
  expect(await owner.listVersions()).toEqual(adopted);
});

it("rejects packaged versions for a missing resume before writing anything", async () => {
  const { document, resume } = showcaseWorkspace();
  const owner = await storage();
  const head = await owner.load(document);
  const stray = await archivedVersion(document, resume.id);
  const incoming = { ...document, resumes: [] };
  await expect(
    owner.replace(head, incoming, "replace", {
      versions: [{ ...stray, pdf: new Blob([Uint8Array.from(stray.pdf)]) }],
    }),
  ).rejects.toMatchObject({ code: "invalid" });
  expect((await owner.load()).revision).toBe(head.revision);
  expect(await owner.previous()).toBeUndefined();
});

it("stages account versions in bounded requests and resumes an interrupted import with the same identities", async () => {
  const { document, resume } = showcaseWorkspace();
  const head = await (await storage()).load(document);
  const version = await archivedVersion(document, resume.id);
  const versions: IncomingVersion[] = [
    { ...version, pdf: new Blob([Uint8Array.from(version.pdf)]) },
  ];
  const identity = {
    userId: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
  };
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const held = { snapshot: [] as string[], pdf: [] as string[] };
  let lose = true;
  const backend = await openAccountBackend(identity, {
    fetch: async (input, init) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body;
      calls.push({
        method,
        path,
        body: typeof body === "string" ? JSON.parse(body) : body,
      });
      if (path.includes("?part=")) {
        const part = path.endsWith("pdf") ? "pdf" : "snapshot";
        if (part === "pdf" && lose) {
          lose = false;
          throw new Error("lost request");
        }
        held[part].push(version.metadata.versionId);
        return Response.json({ stored: true });
      }
      if (path.endsWith("/imports")) return Response.json(held);
      if (path.endsWith("/replace"))
        return Response.json({ ...head, generation: head.generation + 1 });
      return Response.json(head);
    },
  });
  try {
    await expect(
      backend.replace(head, document, "import", { versions }),
    ).rejects.toMatchObject({ code: "offline" });
    await backend.replace(head, document, "import", { versions });
    const stages = calls.filter(({ path }) => path.endsWith("/imports"));
    expect(stages).toHaveLength(2);
    expect(stages[0].body).toEqual(stages[1].body);
    expect(stages[0].body).toMatchObject({
      versions: [version.metadata],
    });
    const uploads = calls.filter(({ path }) => path.includes("?part="));
    expect(
      uploads.map(({ method, path }) => [method, path.split("=")[1]]),
    ).toEqual([
      ["PUT", "snapshot"],
      ["PUT", "pdf"],
      ["PUT", "pdf"],
    ]);
    const [replacement] = calls.filter(({ path }) => path.endsWith("/replace"));
    expect(replacement.body).toMatchObject({
      kind: "import",
      staged: {
        collectionId: (stages[0].body as { collectionId: string }).collectionId,
        manifestHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    });
  } finally {
    backend.close();
    await deleteAccountStorage(identity.userId);
  }
});

it("round-trips a guest collection at every supported limit through a backup and replacement", async () => {
  const { document } = showcaseWorkspace();
  const resumes = [document.resumes[0].id];
  while (
    resumes.length <
    VERSION_LIMITS.perCollection / VERSION_LIMITS.perResume
  ) {
    const resume = createResume(document, "en-US");
    // A version needs printed content: copy the showcase's selection.
    resume.selection = structuredClone(document.resumes[0].selection);
    document.resumes.push(resume);
    resumes.push(resume.id);
  }
  const owner = await storage();
  const head = await owner.load(document);
  const snapshotBytes = new Map<string, number>();
  for (const id of resumes)
    snapshotBytes.set(
      id,
      (await archivedVersion(head.document, id)).metadata.snapshotBytes,
    );
  const perVersion = Math.floor(
    VERSION_LIMITS.collectionBytes / VERSION_LIMITS.perCollection,
  );
  // Every version also carries an equal share of the private details budget.
  const detailShare = Math.floor(
    VERSION_DETAIL_LIMITS.collectionBytes / VERSION_LIMITS.perCollection,
  );
  const annotated = (length: number) =>
    (["x".repeat(4_000), "y".repeat(length)] as const).reduce(
      (details, body) =>
        applyVersionDetailChange(
          details,
          { kind: "note-add", noteId: crypto.randomUUID(), note: { body } },
          new Date(0).toISOString(),
        ),
      capturedVersionDetails("Title"),
    );
  const filler = detailShare - versionDetailsBytes(annotated(0));
  const versions: IncomingVersion[] = [];
  for (let index = 0; index < VERSION_LIMITS.perCollection; index++) {
    const resumeId = resumes[index % resumes.length];
    // Distinct bytes per version, so a swapped payload cannot pass.
    const pdf = sizedPdf(perVersion - snapshotBytes.get(resumeId)!, index);
    const version = await archivedVersion(head.document, resumeId, { pdf });
    const details = annotated(filler);
    expect(versionDetailsBytes(details)).toBe(detailShare);
    versions.push({
      ...version,
      metadata: { ...version.metadata, details },
      pdf: new Blob([Uint8Array.from(pdf)]),
    });
  }
  const total = versions.reduce(
    (sum, { metadata }) => sum + metadata.pdfBytes + metadata.snapshotBytes,
    0,
  );
  expect(total).toBeLessThanOrEqual(VERSION_LIMITS.collectionBytes);
  expect(total).toBeGreaterThan(
    VERSION_LIMITS.collectionBytes - VERSION_LIMITS.perCollection,
  );

  const adopted = await owner.replace(head, head.document, "replace", {
    versions,
    collections: await owner.collections(),
  });
  const stored = await owner.listVersions();
  expect(stored).toHaveLength(VERSION_LIMITS.perCollection);
  expect(stored.every(({ noteCount }) => noteCount === 2)).toBe(true);

  const controller = await controllerOwner();
  const file = new File([await controller.exportBackup()], BACKUP_FILENAME);
  const imported = await importPortable(
    file,
    "workspace",
    new AbortController().signal,
  );
  if (imported.format !== "verso.backup")
    throw new Error("Expected a backup with versions");
  const byId = <T extends { metadata: { versionId: string } }>(list: T[]) =>
    [...list].sort((a, b) =>
      a.metadata.versionId.localeCompare(b.metadata.versionId),
    );
  const sent = byId(versions);
  const received = byId(imported.versions!);
  expect(received.map(({ metadata }) => metadata)).toEqual(
    sent.map(({ metadata }) => metadata),
  );
  for (let index = 0; index < sent.length; index++) {
    expect(received[index].snapshot).toBe(sent[index].snapshot);
    expect(await sha256Hex(await bytes(received[index].pdf))).toBe(
      sent[index].metadata.pdfSha256,
    );
  }

  // Importing the export again adopts the same identities in a fresh collection.
  const again = await owner.replace(adopted, imported.document, "replace", {
    versions: imported.versions,
    collections: await owner.collections(),
  });
  expect(again.collectionId).not.toBe(adopted.collectionId);
  expect(
    (await owner.listVersions()).map(({ versionId }) => versionId).sort(),
  ).toEqual(stored.map(({ versionId }) => versionId).sort());
}, 120_000);
