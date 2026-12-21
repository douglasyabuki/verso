import { expect, it } from "vitest";

import {
  destinationExists,
  destinationScope,
  parseDestination,
  versionComparison,
} from "@/lib/career/navigation";
import { buildVersionComparison } from "@/lib/career/resume-comparison";
import {
  comparisonPair,
  freezeResume,
  VERSION_BLOCKED,
  VERSION_EMPTY,
  versionBlocker,
  versionDigests,
  versionLimit,
  type VersionSnapshot,
} from "@/lib/career/versions";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";

it("freezes labeled content, source and order without including unused Career details", () => {
  const { document, resume, section } = showcaseWorkspace();
  const [name, unused] = document.profile.fields;
  unused.fact = "unused@example.test";
  resume.profileSelection = [];
  const initial = freezeResume(document, resume.id);
  resume.overrides[name.id] = "Ana Silva";
  const changed = freezeResume(document, resume.id);
  expect(changed.input).toEqual(initial.input);
  expect(changed.snapshot).not.toEqual(initial.snapshot);
  expect(changed.snapshot).not.toContain(unused.fact);
  const frozen = JSON.parse(changed.snapshot);
  expect(frozen.groups[0].rows).toContainEqual(
    expect.objectContaining({
      id: name.id,
      value: "Ana Silva",
      source: "custom",
      label: expect.any(String),
    }),
  );
  expect(frozen.groups).toContainEqual(
    expect.objectContaining({
      label: "Showcase",
      rows: expect.arrayContaining([
        expect.objectContaining({
          kind: "order",
          items: [{ id: section.entries[0].id, label: expect.any(String) }],
        }),
      ]),
    }),
  );
});

it("enforces separate PDF and UTF-8 snapshot limits before dispatch", async () => {
  const { document, resume } = showcaseWorkspace();
  const frozen = freezeResume(document, resume.id);
  await expect(
    versionDigests(frozen, new Uint8Array(4194305), ""),
  ).rejects.toThrow(/PDF exceeds 4 MiB/);
  await expect(
    versionDigests(
      { ...frozen, snapshot: "é".repeat(2097153) },
      new Uint8Array(),
      "",
    ),
  ).rejects.toThrow(/snapshot exceeds 4 MiB/);
});

it("counts snapshots with PDFs and permits the last byte and last slot", () => {
  const next = { resumeId: "a", pdfBytes: 262144, snapshotBytes: 262144 };
  const others = Array.from({ length: 99 }, (_, i) => ({
    ...next,
    resumeId: String(i),
  }));
  expect(versionLimit(others, next)).toBeUndefined();
  expect(versionLimit(others, { ...next, snapshotBytes: 262145 })).toContain(
    "50 MiB",
  );
  expect(versionLimit([...others, next], next)).toContain(
    "100 private versions",
  );
});

it("matches frozen rows by ID and reports one-sided rows as inclusion changes", () => {
  const { document, resume, section } = showcaseWorkspace();
  const freeze = () =>
    (JSON.parse(freezeResume(document, resume.id).snapshot) as VersionSnapshot)
      .groups;
  const [selection] = resume.selection;
  const links = selection.linkIds!;
  const [name] = document.profile.fields;
  selection.linkIds = [links[0]];
  const older = freeze();
  expect(
    buildVersionComparison(older, older).flatMap((group) =>
      [...group.rows, ...group.entries.flatMap((entry) => entry.rows)].flatMap(
        (row) => row.changes,
      ),
    ),
  ).toEqual([]);

  resume.overrides[name.id] = "Ana Souza";
  selection.linkIds = links;
  const groups = buildVersionComparison(older, freeze());
  expect(groups[0].rows.find(({ id }) => id === name.id)).toMatchObject({
    changes: ["wording", "source"],
    cells: [
      { value: "Ana Silva", source: "career" },
      { value: "Ana Souza", source: "custom" },
    ],
  });
  const rows = groups
    .find(({ label }) => label === section.name)!
    .entries.flatMap((entry) => entry.rows);
  const added = rows.filter(({ changes }) => changes.includes("inclusion"));
  expect(added.length).toBeGreaterThan(0);
  for (const row of added)
    expect(row).toMatchObject({
      changes: ["inclusion"],
      cells: [{ included: false }, { included: true }],
    });
  // Removing the same row reads as the mirror image, in the same place.
  expect(
    buildVersionComparison(freeze(), older)
      .find(({ label }) => label === section.name)!
      .entries.flatMap((entry) => entry.rows)
      .map(({ id }) => id),
  ).toEqual(rows.map(({ id }) => id));
});

it("opens a comparison with the nearest older version, or the newest other one", () => {
  const versions = ["c", "b", "a"].map((versionId) => ({ versionId }));
  expect(comparisonPair(versions, "c")).toEqual(["b", "c"]);
  expect(comparisonPair(versions, "b")).toEqual(["a", "b"]);
  expect(comparisonPair(versions, "a")).toEqual(["a", "c"]);
  expect(comparisonPair(versions, "missing")).toBeNull();
  expect(comparisonPair(versions.slice(0, 1), "c")).toBeNull();
});

it("opens a saved resume's Versions view without an editing scope", () => {
  const { document, resume } = showcaseWorkspace();
  const destination = `resume-versions/${resume.id}`;
  expect(parseDestination(destination)).toBe(destination);
  expect(destinationScope(destination)).toBeNull();
  expect(destinationExists(document, destination)).toBe(true);
  expect(destinationExists(document, "resume-versions/gone")).toBe(false);
});

it("accepts version comparison links only for a saved resume", () => {
  const { document, resume } = showcaseWorkspace();
  const destination = `version-compare/${resume.id}/v1`;
  expect(parseDestination(destination)).toBe(destination);
  expect(versionComparison(destination)).toEqual({
    resumeId: resume.id,
    versionId: "v1",
    current: false,
  });
  expect(parseDestination(`${destination}/current`)).toBe(
    `${destination}/current`,
  );
  expect(versionComparison(`${destination}/current`)).toEqual({
    resumeId: resume.id,
    versionId: "v1",
    current: true,
  });
  expect(destinationExists(document, `${destination}/current`)).toBe(true);
  expect(destinationExists(document, destination)).toBe(true);
  expect(destinationExists(document, "version-compare/gone/v1")).toBe(false);
  for (const invalid of [
    `version-compare/${resume.id}`,
    `${destination}/extra`,
    `version-compare/${resume.id}/../v1`,
  ]) {
    expect(parseDestination(invalid)).not.toBe(invalid);
    expect(versionComparison(invalid)).toBeNull();
  }
});

it("refuses to capture a resume with nothing selected or with blocking PDF issues", () => {
  const { document, resume } = showcaseWorkspace();
  expect(versionBlocker(document, resume.id)).toBeNull();
  for (const section of resume.selection) section.hidden = true;
  expect(versionBlocker(document, resume.id)).toBe(VERSION_EMPTY);
  expect(() => freezeResume(document, resume.id)).toThrow(VERSION_EMPTY);
  for (const section of resume.selection) section.hidden = false;
  document.profile.fields[0].wording = {};
  expect(versionBlocker(document, resume.id)).toBe(VERSION_BLOCKED);
  expect(() => freezeResume(document, resume.id)).toThrow(VERSION_BLOCKED);
});
