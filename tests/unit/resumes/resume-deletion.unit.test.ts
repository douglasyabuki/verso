import { expect, it } from "vitest";

import { readScope } from "@/lib/career/model";
import {
  decideResumeDeletion,
  decideResumeRestore,
  type LegacyLink,
  legacyProvenance,
  reviewResumeDeletion,
} from "@/lib/career/resume-deletion";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";

const MIB = 1024 * 1024;
const collectionId = "6f1b2a3c-0000-4000-8000-000000000001";

function setup() {
  const { document, resume } = showcaseWorkspace();
  const head = {
    workspaceId: "workspace",
    collectionId,
    revision: 4,
    generation: 2,
    document,
  };
  const version = (versionId: string, pdfBytes = 10, resumeId = resume.id) => ({
    versionId,
    resumeId,
    snapshotBytes: 5,
    pdfBytes,
  });
  return { head, resume, scope: `resume/${resume.id}`, version };
}

it("revokes a link only when every live PDF is verified for this collection and resume", async () => {
  const { head, scope, resume } = setup();
  const release = (id: string, change = {}) => ({
    id,
    resumeId: resume.id,
    workspaceId: "workspace",
    generation: 2,
    collectionId: collectionId as string | null,
    revokedAt: null as Date | null,
    ...change,
  });
  const link = (
    id: string,
    releases: LegacyLink["releases"],
    latestReleaseId: string | null = releases[0].id,
  ): LegacyLink => ({ id, resumeId: resume.id, latestReleaseId, releases });
  const links = [
    link("verified", [release("v1"), release("v2")]),
    link("unattributed", [release("u1", { collectionId: null })]),
    link("pinned-only", [release("p1")], null),
    link("other-generation", [
      release("g1", { collectionId: null, generation: 1 }),
    ]),
    link("mixed", [release("m1"), release("m2", { collectionId: "another" })]),
    link("revoked-mixed", [
      release("r1"),
      release("r2", { collectionId: "another", revokedAt: new Date() }),
    ]),
    link("revoked", [release("x1", { revokedAt: new Date() })]),
    { ...link("other-resume", [release("o1")]), resumeId: "other" },
  ];
  const review = await reviewResumeDeletion(head, scope, [], links);
  expect(review?.impact).toMatchObject({
    latest: ["revoked-mixed", "unattributed", "verified"],
    pinned: ["p1", "r1", "u1", "v1", "v2"],
    kept: ["mixed", "other-generation"],
  });
});

it("classifies legacy links by the retained workspace that owns every live PDF", () => {
  const active = { workspaceId: "workspace", generation: 2, collectionId };
  const previous = { workspaceId: "old", generation: 1, collectionId: "prior" };
  const release = (change = {}) => ({
    id: "r",
    resumeId: "resume",
    workspaceId: "workspace",
    generation: 2,
    collectionId: collectionId as string | null,
    revokedAt: null as Date | null,
    ...change,
  });
  const status = (...releases: LegacyLink["releases"]) =>
    legacyProvenance(
      { id: "link", resumeId: "resume", latestReleaseId: "r", releases },
      active,
      previous,
    );
  expect(status(release())).toBe("current");
  expect(status(release({ collectionId: "prior" }))).toBe("previous");
  expect(
    status(release({ collectionId: null, workspaceId: "old", generation: 1 })),
  ).toBe("previous");
  expect(status(release({ collectionId: "imported" }))).toBe("gone");
  expect(status(release(), release({ collectionId: "prior" }))).toBe("mixed");
  expect(
    status(release(), release({ collectionId: null, generation: 9 })),
  ).toBe("unverified");
  expect(
    status(
      release(),
      release({ collectionId: "prior", revokedAt: new Date() }),
    ),
  ).toBe("current");
  expect(status(release({ revokedAt: new Date() }))).toBe("none");
  expect(
    legacyProvenance(
      {
        id: "link",
        resumeId: "resume",
        latestReleaseId: null,
        releases: [release({ collectionId: "prior" })],
      },
      active,
      null,
    ),
  ).toBe("gone");
});

it("counts the shares of the versions a resume deletion removes", async () => {
  const { head, scope, version } = setup();
  const review = await reviewResumeDeletion(
    head,
    scope,
    [
      { ...version("b"), share: { id: "share-b" } },
      { ...version("a"), share: null },
      { ...version("c"), share: { id: "share-c" } },
    ],
    [],
  );
  expect(review?.impact).toMatchObject({
    versions: ["a", "b", "c"],
    shares: ["share-b", "share-c"],
  });
});

it("binds a confirmation to the resume and exact versions, not their count or unrelated Saves", async () => {
  const { head, scope, version } = setup();
  const review = await reviewResumeDeletion(
    head,
    scope,
    [version("a"), version("b")],
    [],
  );
  const request = { ...review!.request, operationId: crypto.randomUUID() };
  const decide = (
    current = head,
    versions = [version("b"), version("a")],
    starts: Record<string, number> = {},
  ) => decideResumeDeletion(current, request, starts, versions, []);

  const later = {
    ...head,
    revision: 9,
    document: structuredClone(head.document),
  };
  later.document.summary.wording["en-US"] = "Later";
  expect((await decide(later))?.head.document.resumes).toEqual([]);

  expect(await decide(head, [version("a"), version("c")])).toBeNull();
  const renamed = structuredClone(head);
  renamed.document.resumes[0].name = "Renamed";
  expect(await decide(renamed)).toBeNull();
  // A resume restored at a later revision starts a new lifetime.
  expect(
    await decide(later, undefined, { [head.document.resumes[0].id]: 8 }),
  ).toBeNull();
});

it("offers Undo only within the history budget and restores within version limits", async () => {
  const { head, scope, version, resume } = setup();
  const impact = async (pdfBytes: number) =>
    (await reviewResumeDeletion(head, scope, [version("a", pdfBytes)], []))!
      .impact;
  expect((await impact(31 * MIB)).undo).toBe(true);
  expect((await impact(32 * MIB)).undo).toBe(false);

  const value = readScope(head.document, scope);
  const emptied = structuredClone(head);
  emptied.document.resumes = [];
  const request = {
    kind: "resume-restore" as const,
    operationId: crypto.randomUUID(),
    deletionId: crypto.randomUUID(),
    workspaceId: "workspace",
    collectionId,
    generation: 2,
    revision: 4,
    scope,
  };
  const restored = decideResumeRestore(
    emptied,
    request,
    value,
    [version("a")],
    [],
  );
  expect(restored).toMatchObject({
    revision: 5,
    document: { resumes: [resume] },
  });
  expect(
    decideResumeRestore(
      emptied,
      request,
      value,
      [version("a"), version("b")],
      Array.from({ length: 99 }, (_, i) => version(`v${i}`, 1, `r${i}`)),
    ),
  ).toContain("100 private versions");
  expect(decideResumeRestore(head, request, value, [], [])).toMatch(
    /can no longer be restored/,
  );
});
