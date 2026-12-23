import { expect, it } from "vitest";

import { createResume } from "@/lib/career/resumes";
import { backupParts, parseBackup } from "@/lib/career/version-backup";
import {
  applyVersionDetailChange,
  checkVersionDetailsBudget,
  emptyVersionDetails,
  followDetailChange,
  suggestedVersionTitle,
  versionDetailsBytes,
  versionNoteContent,
  versionNoteProblem,
  versionTitleSchema,
} from "@/lib/career/version-details";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import { archivedVersion, sizedPdf } from "@/tests/fixtures/versions";
import { WORKSPACE_BYTES } from "@/types-and-constants/career";
import {
  VERSION_BACKUP_BYTES,
  VERSION_LIMITS,
  type VersionDetailChange,
  type VersionDetails,
} from "@/types-and-constants/versions";

const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 23, 10, minute)).toISOString();
const ids = Array.from({ length: 51 }, () => crypto.randomUUID());
const add = (index: number, body = `Note ${index}`): VersionDetailChange => ({
  kind: "note-add",
  noteId: ids[index],
  note: { body },
});
const apply = (details: VersionDetails, ...changes: VersionDetailChange[]) =>
  changes.reduce(
    (current, change, index) =>
      applyVersionDetailChange(current, change, at(index)),
    details,
  );

it("suggests a title from the resume name and day that always fits the limit", () => {
  const day = new Date(2026, 11, 23);
  const date = day.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  expect(suggestedVersionTitle(" Product  Designer ", day)).toBe(
    `Product Designer · ${date}`,
  );
  expect(suggestedVersionTitle("", day)).toBe(`Untitled resume · ${date}`);
  const long = suggestedVersionTitle("👩‍💻".repeat(80), day);
  expect(versionTitleSchema.safeParse(long).success).toBe(true);
  expect(long.length).toBeLessThanOrEqual(120);
  expect(long.endsWith(`… · ${date}`)).toBe(true);
});

it("requires text, an organization or a role and normalizes optional fields", () => {
  const fields = { body: "", organization: "", role: "", usedOn: "" };
  const problem = (change: Partial<typeof fields>) =>
    versionNoteProblem(versionNoteContent({ ...fields, ...change }));
  expect(problem({ body: "  \n" })).toMatch(/Enter a note/);
  expect(problem({ usedOn: "2026-12-05" })).toMatch(/Enter a note/);
  expect(problem({ organization: "Acme" })).toBeNull();
  expect(problem({ role: "Designer", usedOn: "2026-12-05" })).toBeNull();
  expect(problem({ body: "Sent", usedOn: "2026-02-30" })).toMatch(/date/);
  expect(problem({ body: "x".repeat(4_001) })).toMatch(/length/);
  expect(
    versionNoteContent({
      ...fields,
      body: " one\ntwo ",
      organization: " A  B ",
    }),
  ).toEqual({ body: "one\ntwo", organization: "A B" });
});

it("lists notes newest first and detects only competing edits to the same record", () => {
  const start = apply(emptyVersionDetails(), add(0), add(1));
  expect(start.notes.map(({ body }) => body)).toEqual(["Note 1", "Note 0"]);
  // Another tab edits note 1 and renames; an edit prepared before both still applies to note 0.
  const other = apply(
    start,
    { kind: "note-edit", noteId: ids[1], revision: 1, note: { body: "Other" } },
    { kind: "rename", title: "Renamed", revision: 0 },
  );
  const mine: VersionDetailChange = {
    kind: "note-edit",
    noteId: ids[0],
    revision: 1,
    note: { body: "Mine", role: "Designer" },
  };
  const both = applyVersionDetailChange(other, mine, at(9));
  expect(both).toMatchObject({ title: "Renamed", titleRevision: 1 });
  expect(both.notes).toMatchObject([
    { body: "Other", revision: 2 },
    {
      body: "Mine",
      role: "Designer",
      revision: 2,
      createdAt: at(0),
      updatedAt: at(9),
    },
  ]);
  for (const stale of [
    mine,
    { kind: "note-delete", noteId: ids[1], revision: 1 },
    { kind: "rename", title: "Late", revision: 0 },
  ] satisfies VersionDetailChange[])
    expect(() => applyVersionDetailChange(both, stale, at(10))).toThrow(
      expect.objectContaining({ code: "conflict" }),
    );
  const removed = apply(both, {
    kind: "note-delete",
    noteId: ids[1],
    revision: 2,
  });
  expect(removed.notes).toHaveLength(1);
  // Deleting it again is complete already; editing it is not.
  expect(
    apply(removed, { kind: "note-delete", noteId: ids[1], revision: 2 }),
  ).toBe(removed);
  expect(() =>
    apply(removed, {
      kind: "note-edit",
      noteId: ids[1],
      revision: 2,
      note: { body: "Late" },
    }),
  ).toThrow(/deleted/);
});

it("limits notes per version and the collection's total size, but always accepts reductions", () => {
  const full = apply(
    emptyVersionDetails(),
    ...ids.slice(0, 50).map((_, index) => add(index)),
  );
  expect(() => apply(full, add(50))).toThrow(
    expect.objectContaining({ code: "quota_exceeded" }),
  );
  const smaller = apply(full, {
    kind: "note-delete",
    noteId: ids[0],
    revision: 1,
  });
  const budget = 512 * 1024;
  expect(() =>
    checkVersionDetailsBudget(
      budget - versionDetailsBytes(full),
      smaller,
      full,
    ),
  ).not.toThrow();
  expect(() =>
    checkVersionDetailsBudget(
      budget - versionDetailsBytes(full) + 1,
      smaller,
      full,
    ),
  ).toThrow(/512 KiB/);
  expect(() => checkVersionDetailsBudget(budget, full, smaller)).not.toThrow();
});

it("turns a changed retry of a confirmed addition into an edit of the same note", () => {
  const note = { body: "Second text" };
  expect(
    followDetailChange(add(0), { kind: "note-add", noteId: ids[0], note }),
  ).toEqual({ kind: "note-edit", noteId: ids[0], note, revision: 1 });
  const rename = (title: string, revision: number): VersionDetailChange => ({
    kind: "rename",
    title,
    revision,
  });
  expect(followDetailChange(rename("A", 2), rename("B", 2))).toEqual(
    rename("B", 3),
  );
  expect(followDetailChange(rename("A", 2), rename("B", 7))).toEqual(
    rename("B", 7),
  );
});

it("round-trips titles and notes in a backup and rejects altered or oversized details", async () => {
  const { document, resume } = showcaseWorkspace();
  const version = await archivedVersion(document, resume.id);
  const details = apply(
    emptyVersionDetails(),
    { kind: "rename", title: "Sent to Acme", revision: 0 },
    {
      kind: "note-add",
      noteId: ids[0],
      note: {
        body: "“Quoted”\n— 日本語",
        organization: "Acme",
        usedOn: "2026-12-05",
      },
    },
  );
  version.metadata.details = details;
  const { parts, bytes } = await backupParts("workspace", document, [version]);
  const value = JSON.parse(parts.join(""));
  expect(
    (await parseBackup(value, bytes)).versions[0].metadata.details,
  ).toEqual(details);
  for (const change of [
    (entry: VersionDetails) => (entry.title = " padded "),
    (entry: VersionDetails) => (entry.notes[0].usedOn = "2026-13-01"),
    (entry: VersionDetails) => entry.notes.push(entry.notes[0]),
  ]) {
    const copy = structuredClone(value);
    change(copy.versions[0].details);
    await expect(parseBackup(copy, bytes)).rejects.toThrow();
  }
  // Three versions of 50 maximum notes exceed the collection budget together.
  const large = apply(
    emptyVersionDetails(),
    ...ids.slice(0, 50).map((_, index) => add(index, "x".repeat(4_000))),
  );
  const versions = await Promise.all(
    [1, 2, 3].map(async () => {
      const item = await archivedVersion(document, resume.id);
      item.metadata.details = large;
      return item;
    }),
  );
  await expect(backupParts("workspace", document, versions)).rejects.toThrow(
    /512 KiB/,
  );
});

it("fits a full collection with maximum details and a maximum workspace in the backup limit", async () => {
  const { document } = showcaseWorkspace();
  const resumes = [document.resumes[0].id];
  while (resumes.length < 5) {
    const resume = createResume(document, "en-US");
    document.resumes.push(resume);
    resumes.push(resume.id);
  }
  // 100 versions share the 512 KiB of details evenly.
  const share = Math.floor((512 * 1024) / VERSION_LIMITS.perCollection);
  const empty = versionDetailsBytes(
    apply(emptyVersionDetails(), add(0, ""), add(1, "")),
  );
  const details = apply(
    emptyVersionDetails(),
    add(0, "x".repeat(4_000)),
    add(1, "x".repeat(share - empty - 4_000)),
  );
  expect(versionDetailsBytes(details)).toBe(share);
  const sample = await archivedVersion(document, resumes[0], { padding: 64 });
  const pdf = sizedPdf(
    Math.floor(VERSION_LIMITS.collectionBytes / VERSION_LIMITS.perCollection) -
      sample.metadata.snapshotBytes,
  );
  const versions = [];
  for (let index = 0; index < VERSION_LIMITS.perCollection; index++) {
    const version = await archivedVersion(document, resumes[index % 5], {
      pdf,
      padding: 64,
    });
    versions.push({ ...version, metadata: { ...version.metadata, details } });
  }
  const { parts, bytes } = await backupParts("workspace", document, versions);
  const documentBytes = new TextEncoder().encode(
    JSON.stringify(document),
  ).byteLength;
  expect(bytes - documentBytes + WORKSPACE_BYTES).toBeLessThanOrEqual(
    VERSION_BACKUP_BYTES,
  );
  const parsed = await parseBackup(JSON.parse(parts.join("")), bytes);
  expect(parsed.versions.at(-1)!.metadata.details).toEqual(details);
}, 120_000);
