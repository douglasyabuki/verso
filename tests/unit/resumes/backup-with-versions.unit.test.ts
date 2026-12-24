import { expect, it } from "vitest";

import { createResume } from "@/lib/career/resumes";
import {
  type ArchivedVersion,
  archiveProblem,
  backupParts,
  parseBackup,
} from "@/lib/career/version-backup";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import { archivedVersion, sizedPdf } from "@/tests/fixtures/versions";
import { WORKSPACE_BYTES } from "@/types-and-constants/career";
import {
  VERSION_BACKUP_BYTES,
  VERSION_LIMITS,
} from "@/types-and-constants/versions";

async function packaged(
  document: ReturnType<typeof showcaseWorkspace>["document"],
  versions: ArchivedVersion[],
) {
  const { parts, bytes } = await backupParts("workspace", document, versions);
  const text = parts.join("");
  expect(new TextEncoder().encode(text).byteLength).toBe(bytes);
  return { text, bytes };
}

it("round-trips the workspace and exact version payloads with their original identities", async () => {
  const { document, resume } = showcaseWorkspace();
  const versions = [
    // Differs from the resume's own filename; the other predates filenames.
    await archivedVersion(document, resume.id, {
      pdfBaseFilename: "Sent to Acme",
    }),
    await archivedVersion(document, resume.id, { pdf: sizedPdf(2048, 0) }),
  ];
  const { text, bytes } = await packaged(document, versions);
  const parsed = await parseBackup(JSON.parse(text), bytes);
  expect(parsed.workspaceId).toBe("workspace");
  expect(parsed.document).toEqual(document);
  expect(parsed.versions).toEqual(
    versions.map(({ metadata, snapshot, pdf }) => ({
      metadata,
      snapshot,
      pdf: Uint8Array.from(pdf),
    })),
  );
});

it("rejects a package whose versions were altered, unassociated, duplicated or over a limit", async () => {
  const { document, resume } = showcaseWorkspace();
  const version = await archivedVersion(document, resume.id);
  const { text, bytes } = await packaged(document, [version]);
  const value = JSON.parse(text);
  const variant = async (change: (entry: Record<string, unknown>) => void) => {
    const copy = structuredClone(value);
    change(copy.versions[0]);
    return parseBackup(copy, bytes);
  };
  await expect(
    variant((entry) => {
      const pdf = atob(entry.pdf as string);
      entry.pdf = btoa(pdf.slice(0, 20) + "X" + pdf.slice(21));
    }),
  ).rejects.toThrow(/does not match its digest/);
  await expect(
    variant((entry) => {
      const snapshot = entry.snapshot as { name: string };
      snapshot.name = snapshot.name.replace(/^./, "X");
    }),
  ).rejects.toThrow(/does not match its digest/);
  await expect(
    variant((entry) => {
      entry.resumeId = "missing";
    }),
  ).rejects.toThrow(/belong/);
  await expect(
    variant((entry) => {
      entry.pdf = "not base64!";
    }),
  ).rejects.toThrow(/base64/);
  for (const base of ["", "a/b", "CON", "Ana.pdf", " Ana", null])
    await expect(
      variant((entry) => {
        entry.pdfBaseFilename = base;
      }),
    ).rejects.toThrow();
  const duplicated = structuredClone(value);
  duplicated.versions.push(duplicated.versions[0]);
  await expect(parseBackup(duplicated, bytes)).rejects.toThrow(/twice/);
  await expect(
    parseBackup({ ...value, template: "yabuki-reference@1.0.3" }, bytes),
  ).rejects.toThrow();
  await expect(parseBackup(value, VERSION_BACKUP_BYTES + 1)).rejects.toThrow(
    /72 MiB/,
  );
  const many = await Promise.all(
    Array.from({ length: VERSION_LIMITS.perResume + 1 }, () => version).map(
      async (item) => ({
        ...item,
        metadata: { ...item.metadata, versionId: crypto.randomUUID() },
      }),
    ),
  );
  expect(
    archiveProblem(
      document,
      many.map(({ metadata }) => metadata),
    ),
  ).toMatch(/limit of 20/);
});

it("fits a collection at every supported limit and a maximum workspace within the package cap", async () => {
  const { document } = showcaseWorkspace();
  const resumes = [document.resumes[0].id];
  while (
    resumes.length <
    VERSION_LIMITS.perCollection / VERSION_LIMITS.perResume
  ) {
    const resume = createResume(document, "en-US");
    document.resumes.push(resume);
    resumes.push(resume.id);
  }
  const snapshotPadding = 64;
  const perVersion = Math.floor(
    VERSION_LIMITS.collectionBytes / VERSION_LIMITS.perCollection,
  );
  const sample = await archivedVersion(document, resumes[0], {
    padding: snapshotPadding,
  });
  const pdf = sizedPdf(perVersion - sample.metadata.snapshotBytes, 0xff);
  const versions: ArchivedVersion[] = [];
  for (let index = 0; index < VERSION_LIMITS.perCollection; index++)
    versions.push(
      await archivedVersion(document, resumes[index % resumes.length], {
        pdf,
        padding: snapshotPadding,
      }),
    );
  const total = versions.reduce(
    (sum, { metadata }) => sum + metadata.pdfBytes + metadata.snapshotBytes,
    0,
  );
  expect(total).toBeLessThanOrEqual(VERSION_LIMITS.collectionBytes);
  expect(total).toBeGreaterThan(VERSION_LIMITS.collectionBytes - 1024);
  const { text, bytes } = await packaged(document, versions);
  const documentBytes = new TextEncoder().encode(
    JSON.stringify(document),
  ).byteLength;
  // A document at its own ceiling replaces this one's bytes in the header.
  expect(bytes - documentBytes + WORKSPACE_BYTES).toBeLessThanOrEqual(
    VERSION_BACKUP_BYTES,
  );
  const parsed = await parseBackup(JSON.parse(text), bytes);
  expect(parsed.versions).toHaveLength(VERSION_LIMITS.perCollection);
  expect(parsed.versions.at(-1)!.pdf).toEqual(pdf);
}, 120_000);
