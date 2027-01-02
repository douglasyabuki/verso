import { expect, it } from "vitest";

import {
  changedUpdateScopes,
  historyStep,
  projectCareerUpdate,
  rebaseCareerUpdate,
  withoutUpdatePart,
} from "@/lib/career/career-update";
import {
  applyCommitted,
  commitScopeRequest,
  type CommittedHead,
} from "@/lib/career/commit";
import { draftConflict } from "@/lib/career/conflict";
import {
  applyScope,
  createCareerDocument,
  createEntry,
  readScope,
} from "@/lib/career/model";
import type {
  CareerEntry,
  CareerUpdatePart,
} from "@/types-and-constants/career";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";

const scope = "career-update/one";

function setup() {
  const document = createCareerDocument();
  const [experience, , , , certifications] = document.sections;
  const role = {
    ...createEntry("experience"),
    id: "role",
    name: "Northwind",
  };
  const head: CommittedHead = {
    workspaceId: "workspace",
    revision: 1,
    generation: 0,
    document: applyScope(document, `new-entry/${experience.id}/role`, role),
  };
  const english: CareerEntry = {
    ...createEntry("languages"),
    id: "english",
    name: "English",
    evidence: [{ id: "attachment", entryId: "toefl", archived: false }],
  };
  const parts: CareerUpdatePart[] = [
    {
      scope: "languages",
      values: [...document.languages, { tag: "pt-BR", active: true }],
    },
    {
      scope: "new-section/spoken",
      values: {
        id: "spoken",
        kind: "languages",
        icon: defaultSectionIcons.languages,
        name: "Languages",
        heading: { "pt-BR": "Idiomas" },
        archived: false,
      },
    },
    {
      scope: `new-entry/${certifications.id}/toefl`,
      values: { ...createEntry("certifications"), id: "toefl", name: "TOEFL" },
    },
    { scope: "new-entry/spoken/english", values: english },
    {
      scope: "entry/role",
      values: {
        ...role,
        name: "Northwind Ltd",
        achievements: [
          { id: "detail", archived: false, wording: { "pt-BR": "Relatório" } },
        ],
      },
    },
  ];
  const request = {
    workspaceId: "workspace",
    generation: 0,
    scope,
    baseline: readScope(head.document, scope, parts),
    values: parts,
  };
  return { head, parts, request, role, experience };
}

function commit(
  head: CommittedHead,
  request: ReturnType<typeof setup>["request"],
) {
  const decision = commitScopeRequest(head, request);
  if (!decision.ok) throw new Error(decision.message);
  return decision.head;
}

it("commits every record of a combined update as one revision", () => {
  const { head, request } = setup();
  expect(request.baseline).toMatchObject([
    { scope: "languages" },
    { values: null },
    { values: null },
    { values: null },
    { values: { name: "Northwind" } },
  ]);
  const next = commit(head, request);
  expect(next.revision).toBe(2);
  expect(readScope(next.document, "entry/role")).toMatchObject({
    name: "Northwind Ltd",
  });
  expect(readScope(next.document, "entry/english")).toMatchObject({
    evidence: [{ entryId: "toefl" }],
  });
});

it("commits nothing when one record is invalid", () => {
  const { head, request, parts } = setup();
  expect(
    commitScopeRequest(head, {
      ...request,
      // Its section is never created.
      values: parts.filter(({ scope }) => !scope.startsWith("new-section/")),
    }),
  ).toMatchObject({ ok: false, reason: "conflict" });
  expect(() =>
    commitScopeRequest(head, {
      ...request,
      values: [...parts, { scope: "resume/any", values: null }],
    }),
  ).toThrow();
  expect(head.document.sections).toHaveLength(5);
});

it("conflicts only when an included record changed", () => {
  const { head, request, role } = setup();
  const unrelated = applyCommitted(head, "summary", {
    ...head.document.summary,
    wording: { "en-US": "Analyst" },
  });
  expect(commitScopeRequest(unrelated, request).ok).toBe(true);

  const changed = applyCommitted(head, "entry/role", {
    ...role,
    name: "Changed",
  });
  expect(commitScopeRequest(changed, request)).toMatchObject({
    ok: false,
    reason: "conflict",
  });
  expect(changedUpdateScopes(changed.document, request)).toEqual([
    "entry/role",
  ]);
  // A record removed from the update no longer conflicts.
  expect(
    commitScopeRequest(changed, {
      ...request,
      values: request.values.filter(({ scope }) => scope !== "entry/role"),
    }).ok,
  ).toBe(true);
});

it("blocks archived records and archive changes inside an update", () => {
  const { head, request, parts } = setup();
  const archived = applyCommitted(head, "archive-entry/role", true);
  expect(commitScopeRequest(archived, request)).toMatchObject({
    ok: false,
    reason: "archived",
  });
  expect(
    commitScopeRequest(head, {
      ...request,
      values: parts.map((part) =>
        part.scope === "entry/role"
          ? { ...part, values: { ...(part.values as object), archived: true } }
          : part,
      ),
    }),
  ).toMatchObject({ ok: false, reason: "conflict" });
});

it("undoes and redoes the whole update as one step", () => {
  const { head, request } = setup();
  const saved = commit(head, request);
  const step = historyStep(
    scope,
    request.baseline,
    request.values,
    saved.document,
  );
  const history = (from: CommittedHead, baseline: unknown, values: unknown) =>
    commit(from, {
      ...request,
      baseline,
      values: values as CareerUpdatePart[],
    });

  const undone = history(saved, step.after, step.before);
  expect(undone.revision).toBe(3);
  expect(undone.document.languages.at(-1)).toEqual({
    tag: "pt-BR",
    active: false,
  });
  expect(readScope(undone.document, "archive-section/spoken")).toBe(true);
  expect(readScope(undone.document, "archive-entry/toefl")).toBe(true);
  expect(readScope(undone.document, "entry/role")).toMatchObject({
    name: "Northwind",
    achievements: [{ id: "detail", archived: true }],
  });

  const redone = history(undone, step.before, step.after);
  expect(redone.document).toEqual(saved.document);
});

it("undoes a later built-in field without erasing its identity", () => {
  const { head } = setup();
  const section = head.document.sections[4];
  const { fields, ...entry } = createEntry("certifications");
  const before = {
    ...entry,
    id: "old",
    fields: fields.filter(({ key }) => key !== "score"),
  };
  const start = applyCommitted(head, `new-entry/${section.id}/old`, before);
  const after = {
    ...entry,
    id: "old",
    fields: fields.map((field) =>
      field.key === "score" ? { ...field, fact: "108" } : field,
    ),
  };
  const saved = applyCommitted(start, "entry/old", after);
  const step = historyStep("entry/old", before, after, saved.document);
  const undone = applyScope(saved.document, step.scope, step.before);
  expect(readScope(undone, "entry/old")).toMatchObject({
    fields: fields.map(({ key }) => ({ key, fact: "" })),
  });
});

it("reconciles creations that another Save already committed", () => {
  const { head, request } = setup();
  const saved = commit(head, request);
  expect(
    draftConflict(saved, {
      ...request,
      draftId: "draft",
      draftVersion: 1,
      baselineRevision: 1,
    }),
  ).not.toBeNull();
  const { values } = rebaseCareerUpdate(saved.document, request);
  expect((values as CareerUpdatePart[]).map(({ scope }) => scope)).toEqual([
    "languages",
    "section/spoken",
    "entry/toefl",
    "entry/english",
    "entry/role",
  ]);
  expect(
    commit(saved, {
      ...request,
      baseline: readScope(saved.document, scope, values),
      values: values as CareerUpdatePart[],
    }).document,
  ).toEqual(saved.document);
});

it("removes a record together with what depends on it", () => {
  const { head, parts } = setup();
  const scopes = (removed: string) => {
    const next = withoutUpdatePart(head.document, parts, removed);
    return typeof next === "string" ? next : next.map((part) => part.scope);
  };
  const certification = parts[2].scope;

  const next = withoutUpdatePart(head.document, parts, certification);
  expect(next).toHaveLength(4);
  expect(
    (next as CareerUpdatePart[]).find(({ scope }) => scope.endsWith("english"))
      ?.values,
  ).not.toHaveProperty("evidence");
  expect(scopes("new-section/spoken")).toEqual([
    "languages",
    certification,
    "entry/role",
  ]);
  expect(scopes("languages")).toMatch(/need this one/);
  expect(withoutUpdatePart(head.document, [parts[0]], "languages")).toEqual([]);
});

it("drops a record whose only change was a removed attachment", () => {
  const { head, parts } = setup();
  const english = { ...(parts[3].values as CareerEntry), evidence: undefined };
  const document = applyScope(head.document, "career-update/base", [
    parts[0],
    parts[1],
    { ...parts[3], values: english },
  ]);
  const update = [
    parts[2],
    { scope: "entry/english", values: parts[3].values },
  ];
  expect(withoutUpdatePart(document, update, parts[2].scope)).toEqual([]);
});

it("shows unfinished values in a display copy without changing the workspace", () => {
  const { head, parts } = setup();
  const before = structuredClone(head.document);
  const unfinished = parts.map((part) =>
    part.scope === "entry/role"
      ? { ...part, values: { ...(part.values as object), name: 7 } }
      : part,
  );
  const shown = projectCareerUpdate(head.document, [
    ...unfinished,
    { scope: "entry/gone", values: null },
  ]);
  expect(shown.sections.at(-1)).toMatchObject({
    id: "spoken",
    entries: [{ id: "english" }],
  });
  expect(shown.sections[0].entries[0].name).toBe(7);
  expect(head.document).toEqual(before);
});
