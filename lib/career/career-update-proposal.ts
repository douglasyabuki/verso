import { z } from "zod";

import {
  comparableText,
  comparableUrl,
  sameCareerEntry,
  sameDetail,
} from "@/lib/career/career-duplicates";
import { sameLanguageTag } from "@/lib/career/language-tag";
import {
  builtinFieldType,
  careerIdSchema,
  careerLanguageSchema,
  careerTextSchema,
  createEntry,
  entrySchema,
  fieldSchema,
  linkSchema,
  readScope,
} from "@/lib/career/model";
import { canonicalJson, sha256Hex } from "@/lib/career/output";
import { CAREER_TERMS, sectionFieldLabel } from "@/lib/career/terminology";
import {
  type RichText,
  richTextSchema,
  sameWording,
  wordingText,
} from "@/lib/career/wording";
import {
  BUILTIN_FIELDS,
  CAREER_LIMITS,
  type CareerDocument,
  type CareerEntry,
  type CareerField,
  type CareerSection,
  type CareerUpdatePart,
  CURRENTLY_WORKING_LABEL,
  EVIDENCE_LIMIT,
  mib,
  SECTION_KINDS,
} from "@/types-and-constants/career";
import {
  defaultSectionIcons,
  sectionIconIds,
} from "@/types-and-constants/section-icons";

export const CAREER_PROPOSAL_FORMAT = "verso.career-proposal";
/** Bounds shared by pasted, imported, and connected proposals. */
export const CAREER_PROPOSAL_LIMITS = {
  bytes: 1024 * 1024,
  changes: 500,
  notes: 200,
  text: 2_000,
} as const;

const key = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,60}$/)
  .describe("Your own name for this record, unique in this handoff.");
const savedRef = z.strictObject({
  id: careerIdSchema.describe("ID of a record in the shared details."),
});
const ref = z.union([
  savedRef,
  z.strictObject({
    key: key.describe("Key of a record you add in this handoff."),
  }),
]);
const texts = z
  .record(careerLanguageSchema, careerTextSchema)
  .describe("Text by content language tag.");
const richTexts = z
  .record(careerLanguageSchema, richTextSchema)
  .describe("Plain or formatted text by content language tag.");
const detail = z.strictObject({
  key: key.optional(),
  name: z.string().max(CAREER_LIMITS.detailName).optional(),
  wording: richTexts,
});
const link = z.strictObject({
  key: key.optional(),
  name: z.string().max(CAREER_LIMITS.detailName).optional(),
  url: linkSchema.shape.url,
  label: texts.optional(),
});
const common = {
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,60}$/)
    .describe("Unique ID of this change."),
  reason: z.string().max(CAREER_PROPOSAL_LIMITS.text),
  source: z
    .enum(["user", "document", "existing", "wording"])
    .describe(
      "Where it comes from: the user's answer, a supplied document, details already in Verso, or only better wording.",
    ),
};

export const careerChangeSchema = z.discriminatedUnion("op", [
  z.strictObject({
    ...common,
    op: z.literal("addLanguage"),
    tag: careerLanguageSchema,
  }),
  z.strictObject({
    ...common,
    op: z.literal("addSection"),
    key,
    kind: z.enum(SECTION_KINDS),
    name: z.string().min(1).max(CAREER_LIMITS.entryName),
    heading: texts,
    icon: z.enum(sectionIconIds).optional().describe("Custom sections only."),
  }),
  z.strictObject({
    ...common,
    op: z.literal("addEntry"),
    key,
    section: ref,
    name: z.string().max(CAREER_LIMITS.entryName),
    ongoing: z
      .literal(true)
      .optional()
      .describe("Current role. Experience only."),
    fields: z.record(
      z.string(),
      z.union([
        z.strictObject({ wording: texts }),
        z.strictObject({ fact: z.string().max(CAREER_LIMITS.fact) }),
      ]),
    ),
    achievements: z
      .array(detail)
      .max(CAREER_LIMITS.detailsPerEntry)
      .optional()
      .describe("Achievements or details."),
    links: z.array(link).max(CAREER_LIMITS.linksPerOwner).optional(),
  }),
  z.strictObject({
    ...common,
    op: z.literal("addItem"),
    owner: z.union([ref, z.strictObject({ profile: z.literal(true) })]),
    key,
    item: z.discriminatedUnion("type", [
      detail.omit({ key: true }).extend({ type: z.literal("detail") }),
      link.omit({ key: true }).extend({ type: z.literal("link") }),
    ]),
  }),
  z.strictObject({
    ...common,
    op: z.literal("set"),
    target: z.union([
      savedRef,
      z.strictObject({
        profile: z.enum(["fullName", "email", "phone", "city", "country"]),
      }),
      z.strictObject({ summary: z.literal(true) }),
      z.strictObject({ entry: savedRef, field: z.string().max(80) }),
    ]),
    property: z.enum([
      "wording",
      "fact",
      "url",
      "label",
      "heading",
      "name",
      "ongoing",
    ]),
    language: careerLanguageSchema
      .optional()
      .describe("Required for wording, label, and heading."),
    before: z
      .union([richTextSchema, z.boolean(), z.null()])
      .describe("Exact current value, or null when it is empty."),
    after: z.union([richTextSchema, z.boolean()]),
  }),
  z.strictObject({
    ...common,
    op: z.literal("attachCertification"),
    language: ref.describe("Entry in a Languages section."),
    certification: ref.describe("Entry in a Certifications section."),
  }),
]);

const note = z.strictObject({
  id: z.string().max(60).optional(),
  text: z.string().min(1).max(CAREER_PROPOSAL_LIMITS.text),
  about: ref.optional(),
});
const duplicate = z.strictObject({
  records: z.array(ref).min(2).max(20),
  text: z.string().min(1).max(CAREER_PROPOSAL_LIMITS.text),
});
const envelope = {
  format: z.literal(CAREER_PROPOSAL_FORMAT),
  schemaVersion: z.literal(1),
  handoffId: careerIdSchema.describe("Copy it from the instructions."),
  proposalId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,60}$/)
    .describe("Your name for this proposal. Reuse it only to correct it."),
  workspaceId: careerIdSchema
    .optional()
    .describe("Copy it from the shared details, if any."),
  revision: z.number().int().nonnegative().optional(),
};

/** Complete contract, also used to generate the schema shown to an AI. */
export const careerProposalSchema = z.strictObject({
  ...envelope,
  changes: z.array(careerChangeSchema).max(CAREER_PROPOSAL_LIMITS.changes),
  questions: z.array(note).max(CAREER_PROPOSAL_LIMITS.notes).optional(),
  duplicates: z.array(duplicate).max(CAREER_PROPOSAL_LIMITS.notes).optional(),
  recommendations: z.array(note).max(CAREER_PROPOSAL_LIMITS.notes).optional(),
});

export type CareerChange = z.infer<typeof careerChangeSchema>;
type SetChange = Extract<CareerChange, { op: "set" }>;
type Ref = z.infer<typeof ref>;
type Note = z.infer<typeof note>;

/** One change, or why it cannot be read. */
export type ParsedCareerChange =
  { id: string; change: CareerChange } | { id: string; error: string };

export type CareerProposal = {
  handoffId: string;
  proposalId: string;
  workspaceId?: string;
  revision?: number;
  changes: ParsedCareerChange[];
  questions: Note[];
  duplicates: z.infer<typeof duplicate>[];
  recommendations: Note[];
  /** Notes that did not follow the format. */
  unreadable: number;
};

/** Read the readable members of a list and count the others.
 * @param schema Item schema.
 * @param values Untrusted list.
 * @returns Valid items with the number skipped.
 * @example readable(note, value.questions).items
 */
function readable<T>(schema: z.ZodType<T>, values: unknown[] = []) {
  const items = values.flatMap((value) => {
    const { data } = schema.safeParse(value);
    return data === undefined ? [] : [data];
  });
  return { items, skipped: values.length - items.length };
}

/** Parse a Career details proposal, keeping unreadable changes beside valid ones.
 * @param source JSON text, optionally inside one Markdown code fence.
 * @returns {CareerProposal | string} The parsed proposal, or an error that blocks all of it.
 * @example readCareerProposal(await file.text())
 */
export function readCareerProposal(source: string): CareerProposal | string {
  if (new TextEncoder().encode(source).length > CAREER_PROPOSAL_LIMITS.bytes)
    return `Use a proposal of ${mib(CAREER_PROPOSAL_LIMITS.bytes)} or less. Ask your AI to send it in smaller parts.`;
  const fenced = /^(`{3,})[^\n`]*\n([\s\S]*)\n\1$/.exec(source.trim());
  let value: unknown;
  try {
    value = JSON.parse(fenced ? fenced[2] : source);
  } catch {
    return "This is not valid JSON. Add only the proposal, without other text.";
  }
  const head = z
    .looseObject({ format: z.string(), schemaVersion: z.unknown().optional() })
    .safeParse(value).data;
  if (head?.format === "verso.review-proposal")
    return "These are suggestions for a resume. Add them in Review a resume with AI.";
  if (head?.format !== CAREER_PROPOSAL_FORMAT)
    return "This is not a Career details proposal.";
  if (head.schemaVersion !== 1)
    return "This Career details proposal version is unsupported.";
  const list = z.array(z.unknown()).optional();
  const result = z
    .looseObject({
      ...envelope,
      changes: z.array(z.unknown()),
      questions: list,
      duplicates: list,
      recommendations: list,
    })
    .safeParse(value);
  if (!result.success) {
    const { path, message } = result.error.issues[0];
    return `The proposal is incomplete: ${path.join(".") || "file"}: ${message}`;
  }
  const { data } = result;
  if (data.changes.length > CAREER_PROPOSAL_LIMITS.changes)
    return `A proposal can contain at most ${CAREER_PROPOSAL_LIMITS.changes} changes. Ask your AI to send it in smaller parts.`;
  const questions = readable(note, data.questions);
  const duplicates = readable(duplicate, data.duplicates);
  const recommendations = readable(note, data.recommendations);
  const seen = new Set<string>();
  return {
    handoffId: data.handoffId,
    proposalId: data.proposalId,
    ...(data.workspaceId && { workspaceId: data.workspaceId }),
    ...(data.revision !== undefined && { revision: data.revision }),
    changes: data.changes.map((item, index): ParsedCareerChange => {
      const parsed = careerChangeSchema.safeParse(item);
      if (!parsed.success) {
        const { path, message } = parsed.error.issues[0];
        const id = z.looseObject({ id: z.string() }).safeParse(item).data?.id;
        return {
          id: `#${index + 1}${id ? ` ${id.slice(0, 60)}` : ""}`,
          error: `${path.length ? `${path.join(".")}: ` : ""}${message}`,
        };
      }
      const change = parsed.data;
      if (seen.has(change.id))
        return {
          id: `#${index + 1} ${change.id}`,
          error: "Another change already uses this ID.",
        };
      seen.add(change.id);
      return { id: change.id, change };
    }),
    questions: questions.items.slice(0, CAREER_PROPOSAL_LIMITS.notes),
    duplicates: duplicates.items.slice(0, CAREER_PROPOSAL_LIMITS.notes),
    recommendations: recommendations.items.slice(
      0,
      CAREER_PROPOSAL_LIMITS.notes,
    ),
    unreadable:
      questions.skipped + duplicates.skipped + recommendations.skipped,
  };
}

/** Name the new records of one entry so each gets a stable ID.
 * @param entryKey Key of the entry.
 * @returns Names for its fields, details, and links.
 * @example entryNames("role").field("title") // "role/field/title"
 */
const entryNames = (entryKey: string) => ({
  field: (name: string) => `${entryKey}/field/${name}`,
  detail: (index: number, own?: string) => own ?? `${entryKey}/detail/${index}`,
  link: (index: number, own?: string) => own ?? `${entryKey}/link/${index}`,
});

const refName = (value: Ref) => ("key" in value ? value.key : `#${value.id}`);
const attachmentName = (language: Ref, certification: Ref) =>
  `${refName(language)}/attachment/${refName(certification)}`;
const laterFieldName = (entryId: string, field: string) =>
  `#${entryId}/field/${field}`;

/** Stable IDs of the records a proposal can create, by their name in the handoff. */
export type CareerProposalIds = ReadonlyMap<string, string>;

/** Derive the ID of every record a proposal names, so importing it again finds the same records.
 * @param workspaceId Destination workspace.
 * @param proposal Parsed proposal.
 * @returns {Promise<CareerProposalIds>} IDs that depend only on the workspace, handoff, and record name.
 * @example const ids = await careerProposalIds(head.workspaceId, proposal)
 */
export async function careerProposalIds(
  workspaceId: string,
  { handoffId, changes }: CareerProposal,
): Promise<CareerProposalIds> {
  const names = new Set<string>();
  const addRef = (value: Ref) => "key" in value && names.add(value.key);
  for (const item of changes) {
    if (!("change" in item)) continue;
    const { change } = item;
    if (change.op === "addSection") names.add(change.key);
    if (change.op === "addEntry") {
      names.add(change.key);
      addRef(change.section);
      const name = entryNames(change.key);
      for (const field of new Set(Object.values(BUILTIN_FIELDS).flat()))
        names.add(name.field(field));
      change.achievements?.forEach((value, index) =>
        names.add(name.detail(index, value.key)),
      );
      change.links?.forEach((value, index) =>
        names.add(name.link(index, value.key)),
      );
    }
    if (change.op === "addItem") {
      names.add(change.key);
      if (!("profile" in change.owner)) addRef(change.owner);
    }
    if (change.op === "set" && "entry" in change.target)
      names.add(laterFieldName(change.target.entry.id, change.target.field));
    if (change.op === "attachCertification") {
      addRef(change.language);
      addRef(change.certification);
      names.add(attachmentName(change.language, change.certification));
    }
  }
  return new Map(
    await Promise.all(
      [...names].map(
        async (name) =>
          [
            name,
            `ai-${(await sha256Hex(canonicalJson([workspaceId, handoffId, name]))).slice(0, 40)}`,
          ] as const,
      ),
    ),
  );
}

export type CareerChangeStatus =
  | "ready"
  /** A similar record exists; the user decides whether to add another. */
  | "duplicate"
  /** The saved value differs from the one the AI read. */
  | "stale"
  /** The record has an unsaved draft. */
  | "editing"
  | "archived"
  | "missing"
  | "saved"
  | "invalid";

export type CareerProposalRow = {
  id: string;
  change?: CareerChange;
  status: CareerChangeStatus;
  message?: string;
  kind: "addition" | "change";
  /** Section and entry headings, then the item inside them. */
  section: string;
  entry?: string;
  label: string;
  language?: string;
  /** The value is used in every language. */
  shared: boolean;
  /** Changing an existing fact always needs an individual choice. */
  confirm: boolean;
  /** Bold, italics, and links are supported. */
  rich?: boolean;
  /** Changes that create what this one needs. */
  needs: string[];
  /** Value the AI read, the saved value, and the suggested value of a `set` change. */
  original?: RichText;
  saved?: RichText;
  proposed?: RichText;
  /** Record this addition resembles; the ID is absent when it is another suggestion. */
  similar?: { id?: string; name: string };
  /** Saved record to open for this row. */
  destination?: string;
};

/** Choices the user made while reviewing, by change ID. */
export type CareerProposalChoices = {
  /** Replacement text for a `set` change or a detail in one language. */
  edits?: Readonly<Record<string, RichText>>;
  /** Accepted duplicates (`true`) and the saved value an accepted stale change replaces. */
  accepted?: Readonly<Record<string, string | true>>;
};

export type CareerProposalContext = {
  workspaceId: string;
  document: CareerDocument;
  ids: CareerProposalIds;
  /** Scopes with an unsaved draft or stored recovery. */
  busy?: ReadonlySet<string>;
} & CareerProposalChoices;

type Localized = Record<string, RichText>;
type Located = {
  scope: string;
  node: Record<string, unknown>;
  section: string;
  entry?: string;
  label: string;
  field?: CareerField;
  rich?: boolean;
  archived?: string;
  owner?: CareerEntry;
  kind?: CareerSection["kind"];
};

const LOCALIZED = ["wording", "label", "heading"];

/** Name an entry for display.
 * @param entry Saved or new entry.
 * @returns {string} Internal name, else its first title text, else "Untitled entry".
 * @example entryName(entry)
 */
function entryName(entry: Pick<CareerEntry, "name" | "fields">): string {
  return (
    entry.name.trim() ||
    Object.values(entry.fields[0]?.wording ?? {}).find(Boolean) ||
    "Untitled entry"
  );
}

const sectionName = ({ name, kind }: Pick<CareerSection, "name" | "kind">) =>
  name || kind;

/** Find a saved entry together with its section.
 * @param document Workspace to search.
 * @param id Entry ID.
 * @returns The entry and section, or undefined.
 * @example findEntry(document, "role")?.section.kind
 */
function findEntry(document: CareerDocument, id: string) {
  for (const section of document.sections) {
    const entry = section.entries.find((item) => item.id === id);
    if (entry) return { section, entry };
  }
}

/** Locate the saved record and property a `set` change names.
 * @param document Workspace to read, or a private copy to change in place.
 * @param change Suggested value.
 * @param ids Stable IDs for a built-in field the entry does not store yet.
 * @returns {Located | string} The record, or why the property does not exist on it.
 * @example locate(document, change, ids)
 */
function locate(
  document: CareerDocument,
  { target, property }: SetChange,
  ids: CareerProposalIds,
): Located | string {
  const wrong = "This record does not have that property.";
  const allow = (located: Omit<Located, "node">, node: object, ok: string[]) =>
    ok.includes(property)
      ? { ...located, node: node as Record<string, unknown> }
      : wrong;
  const field = (located: Omit<Located, "node" | "label">, item: CareerField) =>
    allow(
      {
        ...located,
        label: sectionFieldLabel(item.key, located.kind),
        field: item,
      },
      item,
      [item.type === "text" ? "wording" : "fact"],
    );
  const linkLabel = { url: "Link address", label: "Link label" };
  const profile = { scope: "profile", section: "Profile" };
  if ("profile" in target)
    return field(
      profile,
      document.profile.fields.find(({ key }) => key === target.profile)!,
    );
  const summary = {
    scope: "summary",
    section: "Summary",
    label: property === "heading" ? "Heading" : "Summary",
    rich: property === "wording",
  };
  if ("summary" in target)
    return allow(summary, document.summary, ["wording", "heading"]);
  if ("entry" in target) {
    const found = findEntry(document, target.entry.id);
    if (!found) return "";
    const { section, entry } = found;
    let item = entry.fields.find(({ key }) => key === target.field);
    if (!item) {
      if (
        !(BUILTIN_FIELDS[section.kind] as readonly string[]).includes(
          target.field,
        )
      )
        return "This kind of entry has no such field.";
      item = {
        id: ids.get(laterFieldName(entry.id, target.field))!,
        key: target.field,
        type: builtinFieldType(target.field),
        fact: "",
        wording: {},
      };
      // The copy being changed keeps the field; a read leaves the workspace alone.
      if (!Object.isFrozen(entry.fields)) entry.fields.push(item);
    }
    return field(
      {
        scope: `entry/${entry.id}`,
        section: sectionName(section),
        entry: entryName(entry),
        owner: entry,
        kind: section.kind,
        ...archivedBy(section, entry),
      },
      item,
    );
  }
  const { id } = target;
  if (id === document.summary.id)
    return allow(summary, document.summary, ["wording", "heading"]);
  const profileField = document.profile.fields.find((item) => item.id === id);
  if (profileField) return field(profile, profileField);
  const profileLink = document.profile.links.find((item) => item.id === id);
  if (profileLink)
    return allow(
      {
        ...profile,
        label:
          property === "name"
            ? "Link name"
            : linkLabel[property as keyof typeof linkLabel],
        ...(profileLink.archived && { archived: "link" }),
      },
      profileLink,
      ["url", "label", "name"],
    );
  for (const section of document.sections) {
    const place = { section: sectionName(section), kind: section.kind };
    if (section.id === id)
      return allow(
        {
          ...place,
          scope: `section/${id}`,
          label: property === "heading" ? "Section heading" : "Internal name",
          ...archivedBy(section),
        },
        section,
        ["heading", "name"],
      );
    for (const entry of section.entries) {
      const owner = {
        ...place,
        scope: `entry/${entry.id}`,
        entry: entryName(entry),
        owner: entry,
        ...archivedBy(section, entry),
      };
      if (entry.id === id)
        return section.kind !== "experience" && property === "ongoing"
          ? "Only Experience entries can be marked as current."
          : allow(
              {
                ...owner,
                label:
                  property === "ongoing"
                    ? CURRENTLY_WORKING_LABEL
                    : "Internal name",
              },
              entry,
              ["name", "ongoing"],
            );
      const item = entry.fields.find((item) => item.id === id);
      if (item) return field(owner, item);
      const index = entry.achievements.findIndex((item) => item.id === id);
      if (index >= 0) {
        const value = entry.achievements[index];
        const noun = CAREER_TERMS[section.kind].detail;
        return allow(
          {
            ...owner,
            label: `${value.name || `${noun} ${index + 1}`}${property === "name" ? " name" : ""}`,
            rich: true,
            ...(value.archived && { archived: noun.toLowerCase() }),
          },
          value,
          ["wording", "name"],
        );
      }
      const saved = entry.links.find((item) => item.id === id);
      if (saved)
        return allow(
          {
            ...owner,
            label:
              property === "name"
                ? "Link name"
                : linkLabel[property as keyof typeof linkLabel],
            ...(saved.archived && { archived: "link" }),
          },
          saved,
          ["url", "label", "name"],
        );
    }
  }
  return "";
}

/** Name the archive that blocks edits to a record.
 * @param section Owning section.
 * @param entry Owning entry, if any.
 * @returns The archived owner, or nothing.
 * @example archivedBy(section, entry).archived
 */
function archivedBy(
  section: CareerSection,
  entry?: CareerEntry,
): { archived?: string } {
  if (section.archived) return { archived: "section" };
  return entry?.archived ? { archived: "entry" } : {};
}

/** Read the property a `set` change replaces.
 * @param located Record that owns it.
 * @param property Property name.
 * @param language Configured language tag for localized text.
 * @returns {RichText} Current value; blank when it is absent. A checked current role reads "Yes".
 * @example readProperty(located, "wording", "en-US")
 */
function readProperty(
  { node }: Located,
  property: SetChange["property"],
  language?: string,
): RichText {
  if (property === "ongoing") return node.ongoing ? "Yes" : "No";
  const value = node[property];
  if (!LOCALIZED.includes(property))
    return typeof value === "string" ? value : "";
  return (value as Localized | undefined)?.[language!] ?? "";
}

/** Express a suggested value the way `readProperty` does.
 * @param value Value from the proposal.
 * @returns {RichText} Text for comparison and display.
 * @example propertyText(null) // ""
 */
const propertyText = (value: SetChange["before"]): RichText =>
  value === null
    ? ""
    : typeof value === "boolean"
      ? value
        ? "Yes"
        : "No"
      : value;

/** Match a tag to the spelling this workspace uses.
 * @param document Workspace with its content languages.
 * @param tag Tag from the proposal.
 * @returns The configured language, or undefined.
 * @example configured(document, "PT-br")?.tag // "pt-BR"
 */
const configured = (document: CareerDocument, tag: string) =>
  document.languages.find((item) => sameLanguageTag(item.tag, tag));

/** Keep nonblank text under the workspace's language spelling.
 * @param document Workspace with its content languages.
 * @param values Suggested text by language.
 * @returns Text by configured tag.
 * @example localized(document, change.heading)
 */
function localized<T extends RichText>(
  document: CareerDocument,
  values: Record<string, T> = {},
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => wordingText(value).trim())
      .map(([tag, value]) => [configured(document, tag)?.tag ?? tag, value]),
  );
}

/** Build the complete entry an `addEntry` change describes.
 * @param document Workspace with its content languages.
 * @param change Suggested entry.
 * @param kind Kind of its section.
 * @param ids Stable IDs.
 * @returns {CareerEntry | string} The entry, or why it is not valid.
 * @example newEntry(document, change, "experience", ids)
 */
function newEntry(
  document: CareerDocument,
  change: Extract<CareerChange, { op: "addEntry" }>,
  kind: CareerSection["kind"],
  ids: CareerProposalIds,
): CareerEntry | string {
  const name = entryNames(change.key);
  const base = createEntry(kind);
  const unknown = Object.keys(change.fields).find(
    (item) => !base.fields.some(({ key }) => key === item),
  );
  if (unknown !== undefined)
    return `${unknown.slice(0, 80)}: this kind of entry has no such field.`;
  if (change.ongoing && kind !== "experience")
    return "Only Experience entries can be marked as current.";
  const end = change.fields.end;
  if (change.ongoing && end && "fact" in end && end.fact)
    return "A current role cannot have an end date.";
  for (const field of base.fields) {
    const value = change.fields[field.key];
    field.id = ids.get(name.field(field.key))!;
    if (!value) continue;
    const label = sectionFieldLabel(field.key, kind);
    if ((field.type === "text") !== "wording" in value)
      return `${label}: use ${field.type === "text" ? "wording" : "fact"}.`;
    if ("fact" in value) field.fact = value.fact;
    else field.wording = localized(document, value.wording);
    const result = fieldSchema.safeParse(field);
    if (!result.success) return `${label}: ${result.error.issues[0].message}`;
  }
  const entry: CareerEntry = {
    ...base,
    id: ids.get(change.key)!,
    name: change.name,
    ...(change.ongoing && { ongoing: true }),
    achievements: (change.achievements ?? []).map((item, index) => ({
      id: ids.get(name.detail(index, item.key))!,
      archived: false,
      ...(item.name && { name: item.name }),
      wording: localized(document, item.wording),
    })),
    links: (change.links ?? []).map((item, index) => ({
      id: ids.get(name.link(index, item.key))!,
      archived: false,
      ...(item.name && { name: item.name }),
      url: item.url,
      label: localized(document, item.label),
    })),
  };
  const result = entrySchema.safeParse(entry);
  return result.success ? entry : result.error.issues[0].message;
}

/** Collect every language a change writes.
 * @param change Suggested change.
 * @returns {string[]} Distinct tags as the proposal spells them.
 * @example changeLanguages(change) // ["pt-BR"]
 */
export function changeLanguages(change: CareerChange): string[] {
  const maps: (Record<string, unknown> | undefined)[] = [];
  if (change.op === "addSection") maps.push(change.heading);
  if (change.op === "addEntry")
    maps.push(
      ...Object.values(change.fields).map((value) =>
        "wording" in value ? value.wording : undefined,
      ),
      ...(change.achievements ?? []).map(({ wording }) => wording),
      ...(change.links ?? []).map(({ label }) => label),
    );
  if (change.op === "addItem")
    maps.push(
      change.item.type === "detail" ? change.item.wording : change.item.label,
    );
  return [
    ...new Set([
      ...maps.flatMap((map) => Object.keys(map ?? {})),
      ...(change.op === "set" && change.language ? [change.language] : []),
    ]),
  ];
}

/** Find the saved section an `addSection` change should use instead of a second one.
 * @param document Workspace to search.
 * @param change Suggested section.
 * @returns The active section of the same kind, or of the same name for custom sections.
 * @example reusedSection(document, change)?.id
 */
function reusedSection(
  document: CareerDocument,
  change: Extract<CareerChange, { op: "addSection" }>,
): CareerSection | undefined {
  return document.sections.find(
    (section) =>
      section.kind === change.kind &&
      !section.archived &&
      (change.kind !== "custom" ||
        comparableText(section.name) === comparableText(change.name)),
  );
}

/** Resolve references between the changes of one proposal and the saved workspace. */
class Resolver {
  /** Changes that create a record, by key. */
  private readonly creators = new Map<string, CareerChange>();
  private readonly languages = new Map<string, string>();

  /**
   * @param proposal Parsed proposal.
   * @param document Saved workspace.
   * @param ids Stable IDs.
   */
  constructor(
    proposal: CareerProposal,
    readonly document: CareerDocument,
    readonly ids: CareerProposalIds,
  ) {
    for (const item of proposal.changes) {
      if (!("change" in item)) continue;
      const { change } = item;
      if (change.op === "addLanguage")
        this.languages.set(change.tag.toLowerCase(), change.id);
      if ("key" in change && !this.creators.has(change.key))
        this.creators.set(change.key, change);
    }
  }

  /** Report whether another change already claimed this key. */
  repeatsKey(change: CareerChange): boolean {
    return "key" in change && this.creators.get(change.key)?.id !== change.id;
  }

  /** Name the changes that add the languages one change writes.
   * @param change Suggested change.
   * @returns Needed change IDs, or a message when a language is unavailable.
   * @example resolver.needsLanguages(change)
   */
  needsLanguages(change: CareerChange): string[] | string {
    const needs: string[] = [];
    for (const tag of changeLanguages(change)) {
      const saved = configured(this.document, tag);
      if (saved?.active) continue;
      if (saved)
        return `${saved.tag} is inactive. Activate it in Settings › Content languages first.`;
      const added = this.languages.get(tag.toLowerCase());
      if (!added)
        return `${tag} is not a content language. Add it in Settings › Content languages first.`;
      needs.push(added);
    }
    return needs;
  }

  /** Find the section an entry would join.
   * @param value Saved ID or handoff key.
   * @returns The section with the change that creates it, or undefined when neither exists.
   * @example resolver.section({ key: "exp" })?.kind
   */
  section(value: Ref):
    | {
        id: string;
        kind: CareerSection["kind"];
        name: string;
        saved?: CareerSection;
        needs?: string;
      }
    | undefined {
    const id = "id" in value ? value.id : this.ids.get(value.key);
    const saved = this.document.sections.find((item) => item.id === id);
    if (saved)
      return {
        id: saved.id,
        kind: saved.kind,
        name: sectionName(saved),
        saved,
      };
    const creator = "key" in value && this.creators.get(value.key);
    if (!creator || creator.op !== "addSection") return undefined;
    const reused = reusedSection(this.document, creator);
    return reused
      ? {
          id: reused.id,
          kind: reused.kind,
          name: sectionName(reused),
          saved: reused,
        }
      : { id: id!, kind: creator.kind, name: creator.name, needs: creator.id };
  }

  /** Find an entry that exists or that this proposal adds.
   * @param value Saved ID or handoff key.
   * @returns The entry's identity with the change that creates it, or undefined when neither exists.
   * @example resolver.entry({ key: "toefl" })?.kind
   */
  entry(value: Ref):
    | {
        id: string;
        kind: CareerSection["kind"];
        section: string;
        name: string;
        saved?: { section: CareerSection; entry: CareerEntry };
        needs?: string;
      }
    | undefined {
    const id = "id" in value ? value.id : this.ids.get(value.key);
    const saved = id === undefined ? undefined : findEntry(this.document, id);
    if (saved)
      return {
        id: saved.entry.id,
        kind: saved.section.kind,
        section: sectionName(saved.section),
        name: entryName(saved.entry),
        saved,
      };
    const creator = "key" in value && this.creators.get(value.key);
    if (!creator || creator.op !== "addEntry") return undefined;
    const section = this.section(creator.section);
    return (
      section && {
        id: id!,
        kind: section.kind,
        section: section.name,
        name: creator.name || "Untitled entry",
        needs: creator.id,
      }
    );
  }
}

/** Replace the text the user edited while reviewing.
 * @param change Change from the proposal.
 * @param edit Replacement text, if any.
 * @returns {CareerChange} The change with the edited text; other operations are edited later in their own editors.
 * @example editedChange(change, choices.edits?.[change.id])
 */
function editedChange(change: CareerChange, edit?: RichText): CareerChange {
  if (edit === undefined) return change;
  if (change.op === "set" && typeof change.after !== "boolean")
    return { ...change, after: edit };
  if (change.op === "addItem" && change.item.type === "detail") {
    const tags = Object.keys(change.item.wording);
    if (tags.length === 1)
      return {
        ...change,
        item: { ...change.item, wording: { [tags[0]]: edit } },
      };
  }
  return change;
}

/** Read the text a user can edit directly in the review.
 * @param change Change from the proposal.
 * @returns {RichText | undefined} Its single text value, or undefined when it needs an editor.
 * @example editableText(change)
 */
export function editableText(change: CareerChange): RichText | undefined {
  if (change.op === "set" && typeof change.after !== "boolean")
    return change.after;
  if (change.op === "addItem" && change.item.type === "detail") {
    const values = Object.values(change.item.wording);
    if (values.length === 1) return values[0];
  }
}

/** Compare every change with the saved workspace and say what the user can do with it.
 * Nothing here changes the workspace.
 * @param proposal Parsed proposal.
 * @param context Saved workspace, stable IDs, open drafts, and the user's choices.
 * @returns {CareerProposalRow[]} One row per change, in proposal order.
 * @example careerProposalRows(proposal, { workspaceId, document, ids })
 */
export function careerProposalRows(
  proposal: CareerProposal,
  {
    workspaceId,
    document,
    ids,
    busy = new Set(),
    edits = {},
    accepted = {},
  }: CareerProposalContext,
): CareerProposalRow[] {
  const resolver = new Resolver(proposal, document, ids);
  const foreign =
    proposal.workspaceId !== undefined && proposal.workspaceId !== workspaceId;
  const properties = new Map<string, number>();
  const propertyKey = ({ target, property, language }: SetChange) => {
    // Different ways to name one record must collide.
    const node =
      "entry" in target
        ? findEntry(document, target.entry.id)?.entry.fields.find(
            ({ key }) => key === target.field,
          )?.id
        : "profile" in target
          ? document.profile.fields.find(({ key }) => key === target.profile)
              ?.id
          : "summary" in target
            ? document.summary.id
            : target.id;
    return JSON.stringify([
      node ?? target,
      property,
      language?.toLowerCase() ?? "",
    ]);
  };
  for (const item of proposal.changes)
    if ("change" in item && item.change.op === "set") {
      const name = propertyKey(item.change);
      properties.set(name, (properties.get(name) ?? 0) + 1);
    }
  const added: {
    id: string;
    sectionKind: CareerSection["kind"];
    entry: CareerEntry;
  }[] = [];

  return proposal.changes.map((item): CareerProposalRow => {
    const blank = {
      id: item.id,
      kind: "addition" as const,
      section: "Other",
      label: item.id,
      shared: false,
      confirm: false,
      needs: [],
    };
    if ("error" in item)
      return { ...blank, status: "invalid", message: item.error };
    const change = editedChange(item.change, edits[item.id]);
    const base: CareerProposalRow = { ...blank, change, status: "ready" };
    const row = (
      status: CareerChangeStatus,
      message?: string,
      extra: Partial<CareerProposalRow> = {},
    ): CareerProposalRow => ({
      ...base,
      ...extra,
      status,
      ...(message && { message }),
    });
    const missing = (extra?: Partial<CareerProposalRow>) =>
      row(
        "missing",
        foreign
          ? "This change belongs to another workspace. Only additions can be used here."
          : "The record this change needs was not found. It may have been deleted, or its own suggestion was not saved.",
        extra,
      );
    if (resolver.repeatsKey(change))
      return row("invalid", "Another change already uses this key.");
    const languages = resolver.needsLanguages(change);

    if (change.op === "addLanguage") {
      const saved = configured(document, change.tag);
      const extra = {
        section: "Content languages",
        label: saved?.tag ?? change.tag,
      };
      if (saved)
        return row("saved", "This language is already available.", extra);
      return busy.has("languages")
        ? row("editing", EDITING, extra)
        : row("ready", undefined, extra);
    }

    if (change.op === "addSection") {
      const extra = { section: change.name, label: "Section" };
      const id = ids.get(change.key)!;
      const own = document.sections.find((section) => section.id === id);
      if (own)
        return row("saved", alreadyAdded(own.archived), {
          ...extra,
          destination: `section/${id}`,
        });
      if (typeof languages === "string")
        return row("invalid", languages, extra);
      const reused = reusedSection(document, change);
      if (!reused)
        return change.icon && change.kind !== "custom"
          ? row("invalid", "Only custom sections can choose an icon.", extra)
          : row("ready", undefined, { ...extra, needs: languages });
      const destination = `section/${reused.id}`;
      const place = {
        section: sectionName(reused),
        label: "Section heading",
        destination,
      };
      const fills = Object.keys(localized(document, change.heading)).filter(
        (tag) => !reused.heading[tag]?.trim(),
      );
      if (!fills.length)
        return row("saved", "Verso uses your existing section.", place);
      return busy.has(destination)
        ? row("editing", EDITING, place)
        : row(
            "ready",
            `Uses your existing section and adds its missing heading in ${fills.join(", ")}.`,
            { ...place, needs: languages },
          );
    }

    if (change.op === "addEntry") {
      const section = resolver.section(change.section);
      if (!section || (foreign && "id" in change.section))
        return missing({ label: change.name });
      const id = ids.get(change.key)!;
      const extra = {
        section: section.name,
        entry: change.name || "Untitled entry",
        label: `New ${CAREER_TERMS[section.kind].entry}`,
      };
      const own = findEntry(document, id);
      if (own)
        return row("saved", alreadyAdded(own.entry.archived), {
          ...extra,
          destination: `entry/${id}`,
        });
      if (section.saved?.archived)
        return row("archived", archivedMessage("section"), extra);
      if (typeof languages === "string")
        return row("invalid", languages, extra);
      const entry = newEntry(document, change, section.kind, ids);
      if (typeof entry === "string") return row("invalid", entry, extra);
      const needs = [...languages, ...(section.needs ? [section.needs] : [])];
      const similar = [
        ...document.sections
          .filter(({ kind }) => kind === section.kind)
          .flatMap(({ entries }) => entries),
        ...added
          .filter(({ sectionKind }) => sectionKind === section.kind)
          .map(({ entry }) => entry),
      ].find((saved) => sameCareerEntry(section.kind, saved, entry));
      const suggested = added.some((item) => item.entry === similar);
      added.push({ id, sectionKind: section.kind, entry });
      if (similar && accepted[change.id] !== true)
        return row(
          "duplicate",
          `This looks like ${entryName(similar)}${suggested ? ", another suggestion" : similar.archived ? ", which is archived" : ""}.`,
          {
            ...extra,
            needs,
            similar: {
              ...(!suggested && { id: similar.id }),
              name: entryName(similar),
            },
          },
        );
      return row("ready", undefined, { ...extra, needs });
    }

    if (change.op === "addItem") {
      const id = ids.get(change.key)!;
      const isProfile = "profile" in change.owner;
      const owner =
        "profile" in change.owner ? undefined : resolver.entry(change.owner);
      if (!isProfile && (!owner || (foreign && "id" in change.owner)))
        return missing();
      const extra: Partial<CareerProposalRow> = {
        section: owner?.section ?? "Profile",
        ...(owner && { entry: owner.name }),
        label:
          change.item.type === "link"
            ? "New link"
            : `New ${CAREER_TERMS[owner?.kind ?? "custom"].detail.toLowerCase()}`,
        shared: change.item.type === "link",
        rich: change.item.type === "detail",
      };
      if (isProfile && change.item.type === "detail")
        return row("invalid", "The profile holds only links.", extra);
      const lists = isProfile ? document.profile : owner?.saved?.entry;
      const own = [
        ...(lists?.links ?? []),
        ...(owner?.saved?.entry.achievements ?? []),
      ].find((value) => value.id === id);
      const destination = isProfile ? "profile" : `entry/${owner!.id}`;
      if (own)
        return row("saved", alreadyAdded(own.archived), {
          ...extra,
          destination,
        });
      const blocked =
        owner?.saved && archivedBy(owner.saved.section, owner.saved.entry);
      if (blocked?.archived)
        return row("archived", archivedMessage(blocked.archived), extra);
      if (typeof languages === "string")
        return row("invalid", languages, extra);
      if (
        change.item.type === "detail" &&
        !Object.values(change.item.wording).some((value) =>
          wordingText(value).trim(),
        )
      )
        return row("invalid", "Enter some text.", extra);
      if (change.item.type === "link" && !change.item.url)
        return row("invalid", "Enter a link address.", extra);
      if (lists && busy.has(destination)) return row("editing", EDITING, extra);
      const needs = [...languages, ...(owner?.needs ? [owner.needs] : [])];
      const { item } = change;
      const similar =
        item.type === "link"
          ? lists?.links.find(
              (value) =>
                value.url &&
                comparableUrl(value.url) === comparableUrl(item.url),
            )
          : owner?.saved && sameDetail(owner.saved.entry, item.wording);
      if (similar && accepted[change.id] !== true)
        return row(
          "duplicate",
          `The same ${item.type} already exists${similar.archived ? " and is archived" : ""}.`,
          {
            ...extra,
            needs,
            destination,
            similar: { id: similar.id, name: "" },
          },
        );
      return row("ready", undefined, { ...extra, needs, destination });
    }

    if (change.op === "attachCertification") {
      const language = resolver.entry(change.language);
      const certification = resolver.entry(change.certification);
      if (
        !language ||
        !certification ||
        (foreign && ("id" in change.language || "id" in change.certification))
      )
        return missing();
      const extra = {
        section: language.section,
        entry: language.name,
        label: `Attach ${certification.name}`,
        shared: true,
      };
      if (
        language.kind !== "languages" ||
        certification.kind !== "certifications"
      )
        return row(
          "invalid",
          "Attach a Certifications entry to a Languages entry.",
          extra,
        );
      const attached = language.saved?.entry.evidence?.find(
        ({ entryId }) => entryId === certification.id,
      );
      const destination = `entry/${language.id}`;
      if (attached)
        return row(
          attached.archived ? "archived" : "saved",
          attached.archived
            ? "This certification was detached. Attach it again in the language."
            : "This certification is already attached.",
          { ...extra, destination },
        );
      for (const { saved } of [language, certification]) {
        const blocked = saved && archivedBy(saved.section, saved.entry);
        if (blocked?.archived)
          return row("archived", archivedMessage(blocked.archived), extra);
      }
      if ((language.saved?.entry.evidence?.length ?? 0) >= EVIDENCE_LIMIT)
        return row(
          "invalid",
          `A language can have at most ${EVIDENCE_LIMIT} tests and certificates.`,
          extra,
        );
      if (language.saved && busy.has(destination))
        return row("editing", EDITING, extra);
      return row("ready", undefined, {
        ...extra,
        needs: [language.needs, certification.needs].filter(
          (id) => id !== undefined,
        ),
      });
    }

    // A `set` change that quotes an empty value adds information.
    const original = propertyText(change.before);
    const proposed = propertyText(change.after);
    const isText = LOCALIZED.includes(change.property);
    const named = !("profile" in change.target || "summary" in change.target);
    if (foreign && (named || wordingText(original))) return missing();
    const located = locate(frozen(document), change, ids);
    if (located === "") return missing();
    if (typeof located === "string") return row("invalid", located);
    const extra: Partial<CareerProposalRow> = {
      section: located.section,
      ...(located.entry && { entry: located.entry }),
      label: located.label,
      ...(isText && change.language && { language: change.language }),
      shared: !isText && change.property !== "name",
      rich: located.rich === true && change.property === "wording",
      destination: located.scope,
      original,
      proposed,
    };
    if (located.archived)
      return row("archived", archivedMessage(located.archived), extra);
    if (isText && !change.language)
      return row("invalid", "Name the language of this text.", extra);
    if (typeof languages === "string") return row("invalid", languages, extra);
    if (properties.get(propertyKey(change))! > 1)
      return row(
        "invalid",
        "Two suggestions change this value. Ask your AI which one is right.",
        extra,
      );
    const tag =
      change.language &&
      (configured(document, change.language)?.tag ?? change.language);
    const saved = readProperty(located, change.property, tag);
    const existing = wordingText(saved).trim() !== "" && saved !== "No";
    const values = {
      ...extra,
      saved,
      ...(tag && { language: tag }),
      kind: existing ? ("change" as const) : ("addition" as const),
      confirm: existing && extra.shared === true,
      needs: languages,
    };
    const issue = valueIssue(located, change);
    if (issue) return row("invalid", issue, values);
    if (sameWording(saved, proposed))
      return row("saved", "This value is already saved.", values);
    if (
      !sameWording(saved, original) &&
      accepted[change.id] !== savedKey(saved)
    )
      return row(
        "stale",
        "The saved value is not the one your AI read.",
        values,
      );
    if (busy.has(located.scope)) return row("editing", EDITING, values);
    return row("ready", undefined, values);
  });
}

const EDITING = "This record has unsaved edits. Save or discard them first.";
const archivedMessage = (kind: string) =>
  `This ${kind} is archived. Restore it to use this suggestion.`;
const alreadyAdded = (archived: boolean) =>
  archived ? "Already added, and archived." : "Already added.";

const views = new WeakMap<CareerDocument, CareerDocument>();

/** Keep a read from adding missing built-in fields to the saved workspace.
 * @param document Saved workspace.
 * @returns {CareerDocument} A shallow view whose entry field lists are frozen copies.
 * @example locate(frozen(document), change, ids)
 */
function frozen(document: CareerDocument): CareerDocument {
  let view = views.get(document);
  if (!view) {
    view = {
      ...document,
      sections: document.sections.map((section) => ({
        ...section,
        entries: section.entries.map((entry) => ({
          ...entry,
          fields: Object.freeze([...entry.fields]) as CareerField[],
        })),
      })),
    };
    views.set(document, view);
  }
  return view;
}

/** Identify the exact saved value a user agreed to replace.
 * @param saved Current saved value.
 * @returns {string} Text that changes whenever the value does.
 * @example accepted[row.id] = savedKey(row.saved ?? "")
 */
export function savedKey(saved: RichText): string {
  return canonicalJson(saved);
}

/** Check a suggested value with the rules of its editor.
 * @param located Record that owns the property.
 * @param change Suggested value.
 * @returns {string | null} First problem, or null when it is valid.
 * @example valueIssue(located, change)
 */
function valueIssue(
  { node, field, rich, owner }: Located,
  { property, after }: SetChange,
): string | null {
  if ((property === "ongoing") !== (typeof after === "boolean"))
    return property === "ongoing" ? "Use true or false." : "Use text.";
  if (property === "ongoing") {
    const end = owner?.fields.find(({ key }) => key === "end")?.fact;
    return after && end
      ? "Clear the end date before marking this role as current."
      : null;
  }
  if (property === "wording" && rich) return null;
  if (typeof after !== "string")
    return "Formatting is supported only in summaries, achievements, and details.";
  if (LOCALIZED.includes(property)) return null;
  if (field?.key === "end" && owner?.ongoing && after)
    return `Uncheck ${CURRENTLY_WORKING_LABEL} to add an end date.`;
  const limit =
    property === "name"
      ? "entries" in node || "fields" in node
        ? CAREER_LIMITS.entryName
        : CAREER_LIMITS.detailName
      : undefined;
  if (limit !== undefined)
    return after.length > limit ? `Use at most ${limit} characters.` : null;
  const result =
    property === "url"
      ? linkSchema.shape.url.safeParse(after)
      : fieldSchema.safeParse({ ...field, fact: after });
  return result.success ? null : result.error.issues[0].message;
}

/** Add the changes a selection depends on.
 * @param rows Reviewed rows.
 * @param selected Selected change IDs.
 * @returns {Set<string>} The selection with every needed creation that is still selectable.
 * @example withNeeded(rows, new Set(["achievement"]))
 */
export function withNeeded(
  rows: readonly CareerProposalRow[],
  selected: ReadonlySet<string>,
): Set<string> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const result = new Set<string>();
  const add = (id: string) => {
    if (result.has(id)) return;
    result.add(id);
    byId.get(id)?.needs.forEach(add);
  };
  selected.forEach(add);
  return result;
}

/** Find the changes that cannot be used without another one.
 * @param rows Reviewed rows.
 * @param id Change being skipped.
 * @returns {string[]} IDs of all changes that depend on it, directly or through others.
 * @example dependents(rows, "new-section")
 */
export function dependents(
  rows: readonly CareerProposalRow[],
  id: string,
): string[] {
  const found = new Set<string>([id]);
  for (let size = 0; size !== found.size;) {
    size = found.size;
    for (const row of rows)
      if (row.needs.some((need) => found.has(need))) found.add(row.id);
  }
  found.delete(id);
  return [...found];
}

export type CareerUpdatePlan = {
  parts: CareerUpdatePart[];
  /** Changes included in each record of the update, by its scope. */
  changes: Record<string, string[]>;
};

const PHASES: CareerChange["op"][] = [
  "addLanguage",
  "addSection",
  "addEntry",
  "addItem",
  "set",
  "attachCertification",
];

/** Turn the selected changes into the records of one Career update.
 * @param rows Reviewed rows, including the user's edits.
 * @param selected Selected change IDs.
 * @param document Latest saved workspace; it is not changed.
 * @param ids Stable IDs.
 * @param proposal Proposal the rows came from.
 * @returns {CareerUpdatePlan | string} Complete record values in dependency order, or why the selection cannot be used.
 * @example planCareerUpdate(rows, selected, head.document, ids, proposal)
 */
export function planCareerUpdate(
  rows: readonly CareerProposalRow[],
  selected: ReadonlySet<string>,
  document: CareerDocument,
  ids: CareerProposalIds,
  proposal: CareerProposal,
): CareerUpdatePlan | string {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const chosen: CareerChange[] = [];
  for (const id of selected) {
    const row = byId.get(id);
    if (row?.status !== "ready" || !row.change)
      return "Some selected suggestions are no longer available. Review them again.";
    if (row.needs.some((need) => !selected.has(need)))
      return "A selected suggestion needs another one. Review the selection again.";
    chosen.push(row.change);
  }
  if (!chosen.length) return "Select at least one suggestion.";
  const next = structuredClone(document);
  const created = new Map<string, string>();
  const changes: Record<string, string[]> = {};
  const touch = (scope: string, { id }: CareerChange) =>
    (changes[scope] ??= []).push(id);
  const entryScope = (id: string) => created.get(id) ?? `entry/${id}`;
  const resolver = new Resolver(proposal, document, ids);
  chosen.sort((a, b) => PHASES.indexOf(a.op) - PHASES.indexOf(b.op));
  for (const change of chosen) {
    if (change.op === "addLanguage") {
      next.languages.push({ tag: change.tag, active: true });
      touch("languages", change);
    } else if (change.op === "addSection") {
      const heading = localized(next, change.heading);
      const reused = reusedSection(document, change);
      const section = next.sections.find(({ id }) => id === reused?.id);
      if (section) {
        for (const [tag, text] of Object.entries(heading))
          if (!section.heading[tag]?.trim()) section.heading[tag] = text;
        touch(`section/${section.id}`, change);
        continue;
      }
      const id = ids.get(change.key)!;
      next.sections.push({
        id,
        kind: change.kind,
        icon:
          change.kind === "custom" && change.icon
            ? change.icon
            : defaultSectionIcons[change.kind],
        name: change.name,
        heading,
        archived: false,
        entries: [],
      });
      touch(`new-section/${id}`, change);
    } else if (change.op === "addEntry") {
      const target = resolver.section(change.section)!;
      const entry = newEntry(next, change, target.kind, ids);
      if (typeof entry === "string") return entry;
      const section = next.sections.find(({ id }) => id === target.id)!;
      if (section.entries.length >= CAREER_LIMITS.entriesPerSection)
        return `${sectionName(section)} can hold at most ${CAREER_LIMITS.entriesPerSection} entries.`;
      section.entries.push(entry);
      created.set(entry.id, `new-entry/${section.id}/${entry.id}`);
      touch(entryScope(entry.id), change);
    } else if (change.op === "addItem") {
      const id = ids.get(change.key)!;
      const owner =
        "profile" in change.owner
          ? undefined
          : findEntry(next, resolver.entry(change.owner)!.id)!.entry;
      const { item } = change;
      const name = item.name ? { name: item.name } : {};
      if (item.type === "link") {
        const { links } = owner ?? next.profile;
        if (links.length >= CAREER_LIMITS.linksPerOwner)
          return `${owner ? entryName(owner) : "The profile"} can hold at most ${CAREER_LIMITS.linksPerOwner} links.`;
        links.push({
          id,
          archived: false,
          ...name,
          url: item.url,
          label: localized(next, item.label),
        });
      } else {
        if (owner!.achievements.length >= CAREER_LIMITS.detailsPerEntry)
          return `${entryName(owner!)} can hold at most ${CAREER_LIMITS.detailsPerEntry} details.`;
        owner!.achievements.push({
          id,
          archived: false,
          ...name,
          wording: localized(next, item.wording),
        });
      }
      touch(owner ? entryScope(owner.id) : "profile", change);
    } else if (change.op === "set") {
      const located = locate(next, change, ids);
      if (typeof located === "string") return located || "A record is missing.";
      const { node } = located;
      if (change.property === "ongoing") {
        if (change.after) node.ongoing = true;
        else delete node.ongoing;
      } else if (LOCALIZED.includes(change.property))
        node[change.property] = {
          ...(node[change.property] as Localized | undefined),
          [configured(next, change.language!)!.tag]: change.after,
        };
      else node[change.property] = change.after;
      touch(located.scope, change);
    } else {
      const language = findEntry(next, resolver.entry(change.language)!.id)!;
      language.entry.evidence = [
        ...(language.entry.evidence ?? []),
        {
          id: ids.get(attachmentName(change.language, change.certification))!,
          entryId: resolver.entry(change.certification)!.id,
          archived: false,
        },
      ];
      touch(entryScope(language.entry.id), change);
    }
  }
  const order = [
    "languages",
    "profile",
    "summary",
    "new-section",
    "section",
    "new-entry",
    "entry",
  ];
  const rank = (scope: string) => order.indexOf(scope.split("/")[0]);
  return {
    parts: Object.keys(changes)
      .sort((left, right) => rank(left) - rank(right))
      .map((scope) => ({ scope, values: readScope(next, scope) })),
    changes,
  };
}
