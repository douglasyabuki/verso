import { describe, expect, it } from "vitest";

import {
  careerCapabilities,
  careerInstructions,
  careerProposalExample,
  careerProposalJsonSchema,
} from "@/lib/career/career-guide";
import { reviewUpdateImpact } from "@/lib/career/career-impact";
import {
  defaultShareSelection,
  exportCareerDetails,
  isCareerEmpty,
  sharedIds,
  sharedRecords,
} from "@/lib/career/career-share";
import { fitsOneSave } from "@/lib/career/career-update";
import {
  CAREER_PROPOSAL_LIMITS,
  type CareerProposalChoices,
  careerProposalIds,
  careerProposalRows,
  dependents,
  planCareerUpdate,
  readCareerProposal,
  savedKey,
  withNeeded,
} from "@/lib/career/career-update-proposal";
import {
  applyScope,
  createCareerDocument,
  createEntry,
} from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import {
  BUILTIN_FIELDS,
  type CareerDocument,
  type CareerEntry,
  type CareerSection,
  SECTION_KINDS,
} from "@/types-and-constants/career";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";

const WORKSPACE = "workspace";
const common = { reason: "Requested", source: "user" };
const text = (value: string, tag = "en-US") => ({ wording: { [tag]: value } });

function proposal(changes: object[], extra: object = {}) {
  return JSON.stringify({
    format: "verso.career-proposal",
    schemaVersion: 1,
    handoffId: "handoff",
    proposalId: "one",
    changes: changes.map((change, index) => ({
      id: `c${index + 1}`,
      ...common,
      ...change,
    })),
    ...extra,
  });
}

async function review(
  document: CareerDocument,
  source: string,
  choices: CareerProposalChoices & { busy?: Set<string> } = {},
) {
  const parsed = readCareerProposal(source);
  if (typeof parsed === "string") throw new Error(parsed);
  const ids = await careerProposalIds(WORKSPACE, parsed);
  const rows = careerProposalRows(parsed, {
    workspaceId: WORKSPACE,
    document,
    ids,
    ...choices,
  });
  return {
    parsed,
    ids,
    rows,
    status: rows.map((row) => row.status),
    apply(selected = rows.map(({ id }) => id)) {
      const plan = planCareerUpdate(
        rows,
        withNeeded(rows, new Set(selected)),
        document,
        ids,
        parsed,
      );
      if (typeof plan === "string") throw new Error(plan);
      return {
        plan,
        document: applyScope(document, "career-update/test", plan.parts),
      };
    },
  };
}

function entry(
  kind: CareerSection["kind"],
  id: string,
  values: Record<string, string>,
): CareerEntry {
  const base = createEntry(kind);
  return {
    ...base,
    id,
    name: id,
    fields: base.fields.map((field) => ({
      ...field,
      id: `${id}_${field.key}`,
      ...(values[field.key] &&
        (field.type === "text"
          ? text(values[field.key])
          : { fact: values[field.key] })),
    })),
  };
}

/** Established workspace with one role, one certification, and one spoken language. */
function established(): CareerDocument {
  const document = createCareerDocument();
  document.languages.push(
    { tag: "pt-BR", active: true },
    { tag: "fr-FR", active: false },
  );
  document.sections.push({
    id: "spoken",
    kind: "languages",
    icon: defaultSectionIcons.languages,
    name: "Languages",
    heading: {},
    archived: false,
    entries: [entry("languages", "english", { title: "English" })],
  });
  const role = entry("experience", "northwind", {
    title: "Data Analyst",
    organization: "Northwind",
    start: "2021",
  });
  role.achievements.push({
    id: "report",
    archived: false,
    wording: { "en-US": "Built the weekly sales report." },
  });
  document.sections[0].entries.push(role);
  return document;
}

const saved = (document: CareerDocument, id: string) =>
  document.sections
    .flatMap(({ entries }) => entries)
    .find((item) => item.id === id)!;

describe("proposal file", () => {
  it("accepts a fenced proposal and keeps valid changes beside unreadable ones", () => {
    const source = proposal(
      [
        { op: "addLanguage", tag: "de-DE" },
        { op: "deleteEntry", target: "role" },
        { id: "c1", op: "addLanguage", tag: "it-IT" },
      ],
      { questions: [{ text: "When did it end?" }, { answer: 1 }] },
    );
    const parsed = readCareerProposal("```json\n" + source + "\n```");
    if (typeof parsed === "string") throw new Error(parsed);
    expect(parsed.changes.map((item) => "change" in item)).toEqual([
      true,
      false,
      false,
    ]);
    expect(parsed.questions).toEqual([{ text: "When did it end?" }]);
    expect(parsed.unreadable).toBe(1);
  });

  it("rejects other files, versions, and oversized proposals", () => {
    expect(readCareerProposal("notes")).toContain("not valid JSON");
    expect(readCareerProposal('{"format":"verso.workspace"}')).toContain(
      "not a Career details proposal",
    );
    expect(readCareerProposal('{"format":"verso.review-proposal"}')).toContain(
      "Review a resume with AI",
    );
    expect(readCareerProposal(proposal([], { schemaVersion: 2 }))).toContain(
      "unsupported",
    );
    expect(
      readCareerProposal(
        proposal(
          Array.from(
            { length: CAREER_PROPOSAL_LIMITS.changes + 1 },
            () => ({}),
          ),
        ),
      ),
    ).toContain("at most 500");
    expect(
      readCareerProposal(" ".repeat(CAREER_PROPOSAL_LIMITS.bytes + 1)),
    ).toContain("1 MiB");
  });
});

describe("an empty workspace", () => {
  const history = proposal([
    {
      op: "set",
      target: { profile: "fullName" },
      property: "wording",
      language: "en-US",
      before: null,
      after: "Ana Example",
    },
    {
      op: "addSection",
      key: "exp",
      kind: "experience",
      name: "Work",
      heading: { "en-US": "Work" },
    },
    {
      op: "addEntry",
      key: "northwind",
      section: { key: "exp" },
      name: "Northwind",
      ongoing: true,
      fields: { title: text("Data Analyst"), start: { fact: "2022-03" } },
      achievements: [{ key: "n1", ...text("Built a report.") }],
    },
    {
      op: "addSection",
      key: "talks",
      kind: "custom",
      name: "Talks",
      heading: { "en-US": "Talks" },
      icon: "mic-vocal",
    },
    {
      op: "addEntry",
      key: "talk",
      section: { key: "talks" },
      name: "Data talk",
      fields: { title: text("Data talk") },
    },
    {
      op: "addItem",
      key: "site",
      owner: { profile: true },
      item: { type: "link", url: "https://ana.example", label: {} },
    },
  ]);

  it("adds everything once, reusing the default section", async () => {
    const document = createCareerDocument();
    expect(isCareerEmpty(document)).toBe(true);
    const first = await review(document, history);
    expect(first.status).toEqual([
      "ready",
      "saved",
      "ready",
      "ready",
      "ready",
      "ready",
    ]);
    const next = first.apply(
      first.rows.filter(({ status }) => status === "ready").map(({ id }) => id),
    ).document;
    expect(next.sections).toHaveLength(6);
    expect(next.sections[0].entries[0]).toMatchObject({
      name: "Northwind",
      ongoing: true,
      achievements: [{ wording: { "en-US": "Built a report." } }],
    });
    expect(next.sections[5]).toMatchObject({
      icon: "mic-vocal",
      entries: [{ name: "Data talk" }],
    });
    expect(next.profile.links).toHaveLength(1);
    expect(isCareerEmpty(next)).toBe(false);
    // The document the review read is unchanged.
    expect(isCareerEmpty(document)).toBe(true);

    const again = await review(next, history);
    expect(new Set(again.status)).toEqual(new Set(["saved"]));
    expect(again.ids).toEqual(first.ids);
  });

  it("selects a new section with its entry and skips both together", async () => {
    const { rows } = await review(createCareerDocument(), history);
    expect(withNeeded(rows, new Set(["c5"]))).toEqual(new Set(["c5", "c4"]));
    expect(dependents(rows, "c4")).toEqual(["c5"]);
  });

  it("continues a long history in a later batch", async () => {
    const first = await review(createCareerDocument(), history);
    const batch = proposal(
      [
        {
          op: "addItem",
          key: "n2",
          owner: { key: "northwind" },
          item: { type: "detail", ...text("Trained two analysts.") },
        },
      ],
      { proposalId: "two" },
    );
    expect((await review(createCareerDocument(), batch)).status).toEqual([
      "missing",
    ]);
    const next = await review(first.apply(["c3"]).document, batch);
    expect(
      next.apply().document.sections[0].entries[0].achievements,
    ).toHaveLength(2);
  });
});

describe("an established workspace", () => {
  it("combines translation, correction, creation, and an attachment", async () => {
    const document = established();
    const result = await review(
      document,
      proposal([
        {
          op: "set",
          target: { id: "report" },
          property: "wording",
          language: "PT-br",
          before: null,
          after: "Criei o relatório semanal.",
        },
        {
          op: "set",
          target: { id: "northwind_start" },
          property: "fact",
          before: "2021",
          after: "2021-06",
        },
        {
          op: "addEntry",
          key: "toefl",
          section: { id: document.sections[4].id },
          name: "TOEFL iBT",
          fields: { title: text("TOEFL iBT"), score: { fact: "108" } },
        },
        {
          op: "attachCertification",
          language: { id: "english" },
          certification: { key: "toefl" },
        },
      ]),
    );
    expect(result.status).toEqual(["ready", "ready", "ready", "ready"]);
    expect(result.rows.map(({ kind, confirm }) => [kind, confirm])).toEqual([
      ["addition", false],
      ["change", true],
      ["addition", false],
      ["addition", false],
    ]);
    expect(result.rows[3].needs).toEqual(["c3"]);
    const { document: next, plan } = result.apply();
    expect(plan.changes["entry/northwind"]).toEqual(["c1", "c2"]);
    expect(saved(next, "northwind")).toMatchObject({
      achievements: [
        {
          id: "report",
          wording: {
            "en-US": "Built the weekly sales report.",
            "pt-BR": "Criei o relatório semanal.",
          },
        },
      ],
    });
    expect(saved(next, "english").evidence?.[0].entryId).toBe(
      result.ids.get("toefl"),
    );
    expect(fitsOneSave(document, plan.parts)).toBe(true);
  });

  it("asks about duplicates and never selects them alone", async () => {
    const document = established();
    const source = proposal([
      {
        op: "addEntry",
        key: "again",
        section: { id: document.sections[0].id },
        name: "Northwind role",
        fields: {
          title: text("Senior Analyst"),
          organization: text("NORTHWIND"),
          start: { fact: "2021" },
        },
      },
      {
        op: "addItem",
        key: "same",
        owner: { id: "northwind" },
        item: { type: "detail", ...text("Built the weekly sales report") },
      },
      {
        op: "addEntry",
        key: "later",
        section: { id: document.sections[0].id },
        name: "Contoso",
        fields: {
          title: text("Data Analyst"),
          organization: text("Contoso"),
        },
      },
    ]);
    const result = await review(document, source);
    expect(result.status).toEqual(["duplicate", "duplicate", "ready"]);
    expect(result.rows[0].similar?.id).toBe("northwind");
    expect(() => result.apply()).toThrow();
    const accepted = await review(document, source, { accepted: { c1: true } });
    expect(accepted.status[0]).toBe("ready");
  });

  it("requires acceptance of the exact saved value when it changed", async () => {
    const document = established();
    const source = proposal([
      {
        op: "set",
        target: { id: "northwind_title" },
        property: "wording",
        language: "en-US",
        before: "Analyst",
        after: "Lead Analyst",
      },
    ]);
    expect((await review(document, source)).status).toEqual(["stale"]);
    const accepted = { c1: savedKey("Data Analyst") };
    expect((await review(document, source, { accepted })).status).toEqual([
      "ready",
    ]);
    saved(document, "northwind").fields[0].wording["en-US"] = "Changed again";
    expect((await review(document, source, { accepted })).status).toEqual([
      "stale",
    ]);
  });

  it("uses edited text and reports open drafts", async () => {
    const document = established();
    const source = proposal([
      {
        op: "set",
        target: { id: "northwind_title" },
        property: "wording",
        language: "pt-BR",
        before: null,
        after: "Analista",
      },
    ]);
    const edited = await review(document, source, {
      edits: { c1: "Analista de Dados" },
    });
    expect(
      saved(edited.apply().document, "northwind").fields[0].wording,
    ).toEqual({ "en-US": "Data Analyst", "pt-BR": "Analista de Dados" });
    expect(
      (await review(document, source, { busy: new Set(["entry/northwind"]) }))
        .status,
    ).toEqual(["editing"]);
  });

  it("explains changes that cannot be used", async () => {
    const document = established();
    saved(document, "english").archived = true;
    const set = (
      target: object,
      property: string,
      after: unknown,
      extra = {},
    ) => ({
      op: "set",
      target,
      property,
      before: null,
      after,
      ...extra,
    });
    const { status } = await review(
      document,
      proposal([
        set({ id: "gone" }, "wording", "x", { language: "en-US" }),
        set({ id: "northwind_end" }, "fact", "2023-13"),
        set({ id: "english" }, "name", "Inglês", { before: "english" }),
        set({ id: "report" }, "wording", "x", { language: "fr-FR" }),
        set({ id: "report" }, "wording", "x", { language: "ja-JP" }),
        set({ id: "northwind_location" }, "wording", "Lisbon", {
          language: "en-US",
        }),
        set(
          { entry: { id: "northwind" }, field: "location" },
          "wording",
          "Porto",
          {
            language: "en-US",
          },
        ),
        set({ id: "northwind_title" }, "fact", "x"),
        set({ id: "northwind_title" }, "wording", "x"),
      ]),
    );
    expect(status).toEqual([
      "missing",
      "invalid",
      "archived",
      "invalid",
      "invalid",
      "invalid",
      "invalid",
      "invalid",
      "invalid",
    ]);
  });

  it("adds a language together with text that uses it", async () => {
    const result = await review(
      established(),
      proposal([
        set("report", "ja-JP", "レポート"),
        { op: "addLanguage", tag: "ja-JP" },
      ]),
    );
    expect(result.rows[0].needs).toEqual(["c2"]);
    expect(result.apply(["c1"]).document.languages.at(-1)).toEqual({
      tag: "ja-JP",
      active: true,
    });
    function set(id: string, language: string, after: string) {
      return {
        op: "set",
        target: { id },
        property: "wording",
        language,
        before: null,
        after,
      };
    }
  });

  it("stores a built-in field that an older entry lacks", async () => {
    const document = established();
    const old = entry("certifications", "old", { title: "Cloud" });
    old.fields = old.fields.filter(({ key }) => key !== "score");
    document.sections[4].entries.push(old);
    const result = await review(
      document,
      proposal([
        {
          op: "set",
          target: { entry: { id: "old" }, field: "score" },
          property: "fact",
          before: null,
          after: "900",
        },
      ]),
    );
    expect(result.status).toEqual(["ready"]);
    expect(saved(document, "old").fields).toHaveLength(6);
    expect(saved(result.apply().document, "old").fields.at(-1)).toMatchObject({
      key: "score",
      fact: "900",
    });
  });

  it("does not match two certificates that one issuer gave on the same day", async () => {
    const document = established();
    document.sections[4].entries.push(
      entry("certifications", "cloud", {
        title: "Cloud",
        organization: "Example Institute",
        issued: "2024-05",
      }),
    );
    const certificate = (title: string) => ({
      op: "addEntry",
      key: title.toLowerCase(),
      section: { id: document.sections[4].id },
      name: title,
      fields: {
        title: text(title),
        organization: text("Example Institute"),
        issued: { fact: "2024-05" },
      },
    });
    expect(
      (
        await review(
          document,
          proposal([certificate("Security"), certificate("Cloud")]),
        )
      ).status,
    ).toEqual(["ready", "duplicate"]);
  });

  it("keeps only additions from another workspace", async () => {
    const { status } = await review(
      established(),
      proposal(
        [
          {
            op: "set",
            target: { id: "northwind_start" },
            property: "fact",
            before: "2021",
            after: "2022",
          },
          {
            op: "addItem",
            key: "site",
            owner: { profile: true },
            item: { type: "link", url: "https://ana.example" },
          },
        ],
        { workspaceId: "other" },
      ),
    );
    expect(status).toEqual(["missing", "ready"]);
  });
});

it("shows how an update affects each resume without changing its choices", async () => {
  const document = established();
  const resumes = ["en-US", "pt-BR"].map((tag) => ({
    ...createResume(document, tag),
    name: tag,
  }));
  resumes[0].selection = [
    {
      sectionId: document.sections[0].id,
      entryIds: ["northwind"],
      achievementIds: ["report"],
      fieldIds: ["northwind_title", "northwind_start"],
      linkIds: [],
    },
  ];
  resumes[0].overrides = { report: "Tailored" };
  document.resumes = resumes;
  const result = await review(
    document,
    proposal([
      {
        op: "set",
        target: { id: "northwind_title" },
        property: "wording",
        language: "en-US",
        before: "Data Analyst",
        after: "Lead Analyst",
      },
      {
        op: "set",
        target: { id: "report" },
        property: "wording",
        language: "en-US",
        before: "Built the weekly sales report.",
        after: "Created the weekly sales report.",
      },
    ]),
  );
  const { plan, document: next } = result.apply();
  const impact = reviewUpdateImpact(document, plan.parts);
  if ("error" in impact) throw new Error(impact.error);
  expect(impact.map(({ name }) => name)).toEqual(["en-US"]);
  expect(impact[0].items.map(({ kind }) => kind)).toEqual(
    expect.arrayContaining(["text", "override"]),
  );
  expect(next.resumes).toEqual(document.resumes);
});

describe("sharing and instructions", () => {
  it("shares only the chosen records and withholds contact values", () => {
    const document = established();
    document.profile.fields[1].fact = "ana@example.com";
    document.profile.links.push({
      id: "site",
      archived: false,
      url: "https://ana.example",
      label: {},
    });
    const identity = {
      handoffId: "handoff",
      workspaceId: WORKSPACE,
      revision: 3,
    };
    const all = defaultShareSelection(document);
    const details = exportCareerDetails(document, identity, all);
    expect(JSON.stringify(details)).not.toContain("ana");
    expect(details.partial).toBe(true);
    expect(details.profile.fields[1]).toMatchObject({
      notShared: true,
      filled: true,
    });
    expect(sharedIds(details).has("site")).toBe(false);
    expect(sharedIds(details).has("report")).toBe(true);

    const one = exportCareerDetails(document, identity, {
      ...all,
      contact: true,
      sectionIds: [],
      entryIds: ["english"],
    });
    expect(sharedRecords(one)).toEqual(["spoken", "spoken/english"]);
    expect(JSON.stringify(one)).not.toContain("Northwind");
    expect(JSON.stringify(one)).toContain("ana@example.com");
  });

  it("describes every section kind and field from the model", () => {
    const { sections } = careerCapabilities();
    for (const kind of SECTION_KINDS)
      expect(Object.keys(sections[kind].fields)).toEqual([
        ...BUILTIN_FIELDS[kind],
      ]);
    expect(JSON.stringify(careerProposalJsonSchema())).toContain(
      "attachCertification",
    );
  });

  it("gives an example that Verso accepts", async () => {
    const { status } = await review(
      createCareerDocument(),
      JSON.stringify(careerProposalExample("handoff", "en-US")),
    );
    expect(status).toEqual(["saved", "ready"]);
  });

  it("writes instructions for each handoff", () => {
    const files = careerInstructions({
      handoffId: "handoff-1",
      handoff: { via: "files", details: false },
      goals: ["translate"],
    });
    expect(files).toContain("handoff-1");
    expect(files).toContain("You cannot see my current Career details");
    expect(files).not.toContain("submit_career_proposal");
    const connector = careerInstructions({
      handoffId: "handoff-1",
      handoff: { via: "connector", details: true },
      languages: established().languages,
    });
    expect(connector).toContain("submit_career_proposal");
    expect(connector).toContain("en-US, pt-BR");
    expect(connector.length).toBeLessThan(30_000);
  });
});
