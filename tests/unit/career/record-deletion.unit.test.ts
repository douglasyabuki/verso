import { describe, expect, it } from "vitest";

import { commitScopeRequest, type CommittedHead } from "@/lib/career/commit";
import {
  createCareerDocument,
  createEntry,
  readScope,
  validateDocument,
} from "@/lib/career/model";
import {
  cascadeRecordDeletion,
  decideRecordOperation,
  recordDigest,
  type RecordHistoryRequest,
  recordOperationText,
  recordUndoBytes,
  restoreDeletedRecord,
  reviewRecordDeletion,
} from "@/lib/career/record-deletion";
import { createResume } from "@/lib/career/resumes";
import { ACCOUNT_REQUEST_BYTES } from "@/types-and-constants/account";
import type { CareerSection } from "@/types-and-constants/career";

function fixture() {
  const document = createCareerDocument();
  const certificates = document.sections.find(
    ({ kind }) => kind === "certifications",
  )!;
  const certification = createEntry("certifications");
  certification.fields[0].wording = { "en-US": "TOEFL" };
  certificates.entries.push(certification);
  const english = createEntry("languages");
  english.fields[0].wording = { "en-US": "English" };
  english.evidence = [
    { id: "proof", entryId: certification.id, archived: false },
  ];
  const french = createEntry("languages");
  french.fields[0].wording = { "en-US": "French" };
  french.archived = true;
  french.evidence = [
    { id: "detached", entryId: certification.id, archived: true },
  ];
  const languages: CareerSection = {
    id: "languages",
    kind: "languages",
    icon: "languages",
    name: "Languages",
    heading: { "en-US": "Languages" },
    archived: true,
    entries: [english, french],
  };
  document.sections.push(languages);
  const resume = createResume(document, "en-US");
  resume.name = "Blocked resume";
  resume.selection = [
    {
      sectionId: languages.id,
      entryIds: [english.id],
      fieldIds: [english.fields[0].id],
      achievementIds: [],
      linkIds: [],
      evidenceIds: ["proof"],
      hiddenEvidenceDetails: { proof: { score: true } },
      fieldDefaults: ["title"],
    },
    {
      sectionId: certificates.id,
      entryIds: [certification.id],
      hiddenEntryIds: [certification.id],
      fieldIds: [certification.fields[0].id],
      achievementIds: [],
      linkIds: [],
    },
  ];
  resume.createdSectionIds = [certificates.id, languages.id];
  resume.overrides[certification.fields[0].id] = "Tailored TOEFL";
  resume.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: certificates.id,
        rule: "standard",
        defaults: "standard",
        defaultKeep: "section",
      },
    ],
    entries: [
      {
        sectionId: certificates.id,
        entryId: certification.id,
        rule: "standard",
      },
    ],
  };
  document.resumes.push(resume);
  const head: CommittedHead = {
    workspaceId: "workspace",
    generation: 1,
    revision: 4,
    document: validateDocument(document),
  };
  return {
    head,
    english,
    french,
    languages,
    certification,
    certificates,
    resume,
  };
}

describe("career record deletion", () => {
  it("checks the saved certification's owner even when a composite request names another section", () => {
    const { head, certificates, certification, languages, english } = fixture();
    const current = head.document.sections.find(
      ({ id }) => id === certificates.id,
    )!;
    current.archived = true;
    current.entries[0].archived = true;
    head.document.sections.find(({ id }) => id === languages.id)!.archived =
      false;
    const scope = `language-evidence/${certification.id}`;
    const baseline = readScope(head.document, scope);
    const values = {
      languageEntryId: english.id,
      sectionId: head.document.sections[0].id,
      attachmentId: "proof",
      entry: certification,
    };
    expect(
      commitScopeRequest(head, { ...head, scope, baseline, values }),
    ).toMatchObject({
      ok: false,
      reason: "archived",
    });
  });

  it("cascades certification deletion into active and detached Language attachments on archived records", () => {
    const { head, certificates, certification, resume } = fixture();
    const result = cascadeRecordDeletion(head.document, {
      kind: "section",
      id: certificates.id,
    })!;
    expect(
      result.impact.attachments.map(({ language, certification, detached }) => [
        language,
        certification,
        detached,
      ]),
    ).toEqual([
      ["English", "TOEFL", false],
      ["French", "TOEFL", true],
    ]);
    expect(result.impact.resumes).toEqual([
      {
        id: resume.id,
        name: "Blocked resume",
        output: true,
        readiness: false,
        settings: ["Content & order", "Wording", "Layout and reset settings"],
      },
    ]);
    const saved = result.next.resumes[0];
    expect(saved.selection[0]).toMatchObject({
      evidenceIds: [],
      fieldDefaults: ["title"],
    });
    expect(saved.selection[0].hiddenEvidenceDetails).toBeUndefined();
    expect(saved.createdSectionIds).toEqual(["languages"]);
    expect(saved.overrides[certification.fields[0].id]).toBeUndefined();
    expect(saved.layout.entryLayouts).toEqual({
      version: 1,
      sections: [],
      entries: [],
    });
    expect(
      result.next.sections.at(-1)?.entries.map(({ evidence }) => evidence),
    ).toEqual([[], []]);
    expect(restoreDeletedRecord(result.next, result.inverse)).toEqual(
      head.document,
    );
  });

  it("keeps shared certifications when deleting Languages and counts both archive states", () => {
    const { head, certificates, certification, languages } = fixture();
    const result = cascadeRecordDeletion(head.document, {
      kind: "section",
      id: languages.id,
    })!;
    expect(result.impact).toMatchObject({
      activeEntries: 1,
      archivedEntries: 1,
    });
    expect(
      result.next.sections.find(({ id }) => id === certificates.id)?.entries,
    ).toEqual([certification]);
    expect(
      result.next.resumes[0].selection.map(({ sectionId }) => sectionId),
    ).toEqual([certificates.id]);
    expect(restoreDeletedRecord(result.next, result.inverse)).toEqual(
      head.document,
    );
  });

  it("classifies a selected empty section and dormant wording as saved settings only", () => {
    const { head } = fixture();
    const empty = head.document.sections[0];
    const resume = head.document.resumes[0];
    resume.selection.push({
      sectionId: empty.id,
      entryIds: [],
      fieldIds: [],
      achievementIds: [],
      linkIds: [],
    });
    resume.overrides[empty.id] = "Dormant heading";
    const result = cascadeRecordDeletion(head.document, {
      kind: "section",
      id: empty.id,
    })!;
    expect(result.impact.resumes).toEqual([
      {
        id: resume.id,
        name: resume.name,
        output: false,
        readiness: false,
        settings: ["Content & order", "Wording"],
      },
    ]);
  });

  it("reports readiness changes independently of content", () => {
    const { head, languages } = fixture();
    head.document.sections.find(({ id }) => id === languages.id)!.heading = {};
    const result = cascadeRecordDeletion(head.document, {
      kind: "section",
      id: languages.id,
    })!;
    expect(result.impact.resumes[0]).toMatchObject({
      output: true,
      readiness: true,
    });
  });

  it("rejects a changed review, preserves an unrelated Save, then restores and redoes exactly", async () => {
    const { head, certification, resume } = fixture();
    const target = { kind: "entry", id: certification.id } as const;
    const operationId = crypto.randomUUID();
    const { request, inverse } = (await reviewRecordDeletion(
      head,
      target,
      operationId,
    ))!;
    const changed = structuredClone(head);
    changed.document.resumes[0].overrides[certification.fields[0].id] =
      "New override";
    expect(await decideRecordOperation(changed, request, false)).toBeNull();
    const concurrent = structuredClone(head);
    concurrent.revision++;
    concurrent.document.summary.wording = { "en-US": "An unrelated Save" };
    const deleted = (await decideRecordOperation(concurrent, request, false))!;
    expect(deleted.head.document.summary).toEqual(concurrent.document.summary);
    expect(await decideRecordOperation(concurrent, request, true)).toBeNull();
    const original = {
      requestHash: await recordDigest(request),
      kind: "record-delete",
      revision: deleted.head.revision,
      inverseHash: deleted.inverseHash,
    } as const;
    const undo: RecordHistoryRequest = {
      workspaceId: request.workspaceId,
      generation: request.generation,
      target,
      kind: "record-undo",
      deletionId: operationId,
      operationId: crypto.randomUUID(),
      revision: deleted.head.revision,
      inverse,
    };
    deleted.head.document.resumes[0].name = "Renamed after Delete";
    const restored = (await decideRecordOperation(
      deleted.head,
      undo,
      false,
      original,
    ))!;
    const expected = structuredClone(concurrent.document);
    expected.resumes.find(({ id }) => id === resume.id)!.name =
      "Renamed after Delete";
    expect(restored.head.document).toEqual(expected);
    const redo = (await decideRecordOperation(
      restored.head,
      {
        ...undo,
        kind: "record-redo",
        operationId: crypto.randomUUID(),
        revision: restored.head.revision,
      },
      false,
      original,
    ))!;
    expect(redo.head.document).toEqual(deleted.head.document);
  });

  it("measures the strictly validated serialized Undo request in UTF-8 at the byte limit", () => {
    const request: RecordHistoryRequest = {
      kind: "record-undo",
      operationId: crypto.randomUUID(),
      deletionId: crypto.randomUUID(),
      workspaceId: "workspace",
      revision: 1,
      generation: 1,
      target: { kind: "entry", id: "entry" },
      inverse: [{ kind: "value", path: ["sections"], before: "", after: "" }],
    };
    const available =
      ACCOUNT_REQUEST_BYTES -
      new TextEncoder().encode(recordOperationText(request)).byteLength;
    request.inverse[0] = {
      kind: "value",
      path: ["sections"],
      before: "é".repeat(Math.floor(available / 2)) + "a".repeat(available % 2),
      after: "",
    };
    expect(recordUndoBytes(request)).toBe(ACCOUNT_REQUEST_BYTES);
    request.inverse[0].before = String(request.inverse[0].before) + "a";
    expect(recordUndoBytes(request)).toBeUndefined();
    expect(
      recordUndoBytes({ ...request, operationId: "invalid" }),
    ).toBeUndefined();
  });

  it("blocks all Career details editing under an archived section while allowing resume wording and explicit Restore", () => {
    const {
      head,
      english,
      french,
      certification,
      certificates,
      languages,
      resume,
    } = fixture();
    const commit = (scope: string, values: unknown, current = head) =>
      commitScopeRequest(current, {
        ...current,
        scope,
        values,
        baseline: readScope(current.document, scope),
      });
    const addition = createEntry("languages");
    for (const [scope, value] of [
      [`entry/${english.id}`, { ...english, name: "Updated" }],
      [
        `entry/${english.id}`,
        { ...english, evidence: [{ ...english.evidence![0], archived: true }] },
      ],
      [`new-entry/${languages.id}/${addition.id}`, addition],
      [`entries/${languages.id}`, [french.id, english.id]],
      [
        `section/${languages.id}`,
        {
          ...(readScope(head.document, `section/${languages.id}`) as object),
          archived: false,
        },
      ],
      [
        `language-evidence/${addition.id}`,
        {
          languageEntryId: english.id,
          sectionId: certificates.id,
          attachmentId: "new-proof",
          entry: certification,
        },
      ],
    ] as const)
      expect(commit(scope, value)).toMatchObject({
        ok: false,
        reason: "archived",
      });
    expect(commit(`resume-wording/${resume.id}`, {}).ok).toBe(true);
    const restored = commit(`archive-section/${languages.id}`, false);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(
      commit(
        `entry/${english.id}`,
        { ...english, name: "Now editable" },
        restored.head,
      ).ok,
    ).toBe(true);
    expect(
      commit(
        `entry/${french.id}`,
        { ...french, name: "Still archived" },
        restored.head,
      ),
    ).toMatchObject({ reason: "archived" });
  });
});
