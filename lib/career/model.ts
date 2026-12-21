import { z } from "zod";

import { careerDateIssue } from "@/lib/career/date";
import {
  checkEntryLayouts,
  entryKeepSchema,
  entryLayoutsDraftSchema,
  entryLayoutsSchema,
  entryRuleError,
  entryRuleSchema,
  fieldColorsError,
  fieldColorsSchema,
  fieldWeightsError,
  fieldWeightsSchema,
  linkAppearanceSchema,
  normalizeEntryLayouts,
  reusableEntryRulesSchema,
} from "@/lib/career/entry-layout";
import { LANGUAGE_TAG_MAX, parseLanguageTag } from "@/lib/career/language-tag";
import { richTextSchema } from "@/lib/career/wording";
import { settingsSchema } from "@/lib/output/schema";
import type {
  CareerDocument,
  CareerDraft,
  CareerEntry,
  CareerResume,
  CareerSection,
} from "@/types-and-constants/career";
import {
  BUILTIN_FIELDS,
  CAREER_ENTRY_LIMIT,
  CAREER_TEMPLATE,
  CREDENTIAL_CAPTIONS,
  CURRENT_ROLE_WORDING,
  DRAFT_BYTES,
  EVIDENCE_DETAIL_KEYS,
  EVIDENCE_LIMIT,
  FIELD_TYPES,
  HAN_FORM_SETTINGS,
  LATER_FIELDS,
  mib,
  RECOVERY_BYTES,
  RESUME_COLORS,
  SECTION_KINDS,
  SUMMARY_HEADING,
  WORKSPACE_BYTES,
} from "@/types-and-constants/career";
import { appLayoutDefaults, DATE_FORMATS } from "@/types-and-constants/layout";
import { LINK_ICON_IDS } from "@/types-and-constants/link-icons";
import {
  defaultSectionIcons,
  sectionIconIds,
} from "@/types-and-constants/section-icons";

const id = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9_-]+$/);
const text = z.string().max(20_000);
const language = z
  .string()
  .max(LANGUAGE_TAG_MAX)
  .refine(
    (value) => parseLanguageTag(value) !== null,
    "Use a BCP 47 language tag, such as en-US, zh-Hant-TW, or x-internal.",
  );
const wording = z.record(language, text);
const wordingOverrideKey = z.union([
  id,
  z.literal(SUMMARY_HEADING),
  z.enum(CREDENTIAL_CAPTIONS),
  z.literal(CURRENT_ROLE_WORDING),
]);
const starterEntryRuleSchema = z.strictObject({
  version: z.literal(1),
  rule: entryRuleSchema,
  colors: fieldColorsSchema.optional(),
  weights: fieldWeightsSchema.optional(),
  keep: entryKeepSchema.optional(),
  linkAppearance: linkAppearanceSchema.optional(),
});
const date = z
  .string()
  .refine(
    (value) => careerDateIssue(value) === undefined,
    "Use a valid YYYY, YYYY-MM, or YYYY-MM-DD date.",
  );
const url = z
  .string()
  .max(4000)
  .refine((value) => {
    if (!value) return true;
    try {
      return ["https:", "http:", "mailto:", "tel:"].includes(
        new URL(value).protocol,
      );
    } catch {
      return false;
    }
  }, "Use an http, https, mailto, or tel link.");

export const fieldSchema = z
  .strictObject({
    id,
    key: z.string().max(80),
    type: z.enum(FIELD_TYPES),
    fact: z.string().max(4000),
    wording,
  })
  .superRefine((field, ctx) => {
    const validator =
      field.type === "date"
        ? date
        : field.type === "url"
          ? url
          : field.type === "email"
            ? z.union([z.literal(""), z.email()])
            : null;
    const result = validator?.safeParse(field.fact);
    if (result && !result.success)
      ctx.addIssue({
        code: "custom",
        path: ["fact"],
        message: result.error.issues[0].message,
      });
    if (field.type === "text" && field.fact)
      ctx.addIssue({
        code: "custom",
        message: "Display text belongs in language wording, not shared facts.",
      });
    if (field.type !== "text" && Object.keys(field.wording).length)
      ctx.addIssue({
        code: "custom",
        message: "Shared facts cannot have localized copies.",
      });
  });
/** Editor-only name shared across resumes and languages; never rendered. */
const internalName = z.string().max(200).optional();
const achievementSchema = z.strictObject({
  id,
  archived: z.boolean(),
  name: internalName,
  wording: z.record(language, richTextSchema),
});
export const linkSchema = z.strictObject({
  id,
  archived: z.boolean(),
  name: internalName,
  /** Explicit icon override; absent means automatic hostname detection. */
  icon: z.enum(LINK_ICON_IDS).optional(),
  url,
  label: wording,
});
/** A language entry's reference to a shared certification record. Archived
 * attachments are detached but remain usable in existing resume selections. */
const evidenceSchema = z.strictObject({
  id,
  entryId: id,
  archived: z.boolean(),
});

export const entrySchema = z.strictObject({
  id,
  name: z.string().max(500),
  archived: z.boolean(),
  ongoing: z.literal(true).optional(),
  fields: z.array(fieldSchema).max(30),
  achievements: z.array(achievementSchema).max(100),
  links: z.array(linkSchema).max(30),
  evidence: z.array(evidenceSchema).max(EVIDENCE_LIMIT).optional(),
});

/** Resolve the stored type of a built-in field key.
 * @param key Built-in field key.
 * @returns Field type required for that key.
 * @example builtinFieldType("issued") // "date"
 */
export function builtinFieldType(key: string): (typeof FIELD_TYPES)[number] {
  return ["start", "end", "issued", "expires"].includes(key)
    ? "date"
    : key === "url"
      ? "url"
      : key === "credential" || key === "score"
        ? "credential"
        : "text";
}
const sectionIdentitySchema = z
  .strictObject({
    kind: z.enum(SECTION_KINDS),
    icon: z.enum(sectionIconIds),
  })
  .refine(
    (section) =>
      section.kind === "custom" ||
      section.icon === defaultSectionIcons[section.kind],
    {
      path: ["icon"],
      message: "Built-in sections must use their default icon.",
    },
  );

export const sectionPropertiesSchema = sectionIdentitySchema.safeExtend({
  id,
  name: z.string().max(500),
  heading: wording,
  archived: z.boolean(),
});
export const sectionSchema = sectionPropertiesSchema.safeExtend({
  entries: z.array(entrySchema).max(300),
});
export const layoutSchema = settingsSchema
  .omit({ pageSize: true, fontFamily: true })
  .extend({
    paper: z.enum(["a4", "letter"]),
    font: z.enum(["inter", "source-sans", "source-serif"]),
    contactRows: z.enum(["auto", "1", "2", "3", "4", "custom"]),
    contactRowSizes: z.array(z.number().int().min(1).max(60)).max(60),
    contactRowGap: z.number().min(0).max(24),
    contactAlignment: z
      .enum(["match-name", "left", "center", "right", "space-between"])
      .optional(),
    contactItemGap: z
      .union([z.literal("template-default"), z.number().min(0).max(24)])
      .optional(),
    contactSeparator: z.enum(["space", "dot", "bar"]),
    contactLocation: z.enum(["separate", "combined"]).optional(),
    phoneWhatsApp: z.enum(["on", "off"]).optional(),
    credentialDateCaptions: z.enum(["on", "off"]).optional(),
    dateFormat: z.enum(DATE_FORMATS).optional(),
    showDateDay: z.enum(["on", "off"]).optional(),
    entryRules: reusableEntryRulesSchema.optional(),
  });
export const resumeLayoutSchema = layoutSchema
  .omit({ entryRules: true })
  .extend({
    defaults: layoutSchema.optional(),
    entryLayouts: entryLayoutsSchema.optional(),
  });

const evidenceOmissionsSchema = z
  .partialRecord(z.enum(EVIDENCE_DETAIL_KEYS), z.literal(true))
  .refine(
    (fields) => Object.keys(fields).length > 0,
    "Choose at least one detail to hide.",
  );

// Validate entries as tuples because IDs such as __proto__ are valid attachment IDs.
const hiddenEvidenceDetailsSchema = z
  .custom<Record<string, unknown>>((value) => {
    if (typeof value !== "object" || value === null) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }, "Expected attachment IDs mapped to hidden details.")
  .transform((value) => Object.entries(value))
  .pipe(
    z
      .array(z.tuple([id, evidenceOmissionsSchema]))
      .min(1)
      .max(9000),
  )
  .transform((entries) => Object.fromEntries(entries));

const selectionSchema = z.strictObject({
  sectionId: id,
  hidden: z.boolean().optional(),
  hiddenEntryIds: z.array(id).max(300).optional(),
  entryIds: z.array(id).max(300),
  achievementIds: z.array(id).max(30_000),
  fieldIds: z.array(id).max(9000),
  linkIds: z.array(id).max(9000),
  evidenceIds: z.array(id).max(9000).optional(),
  hiddenEvidenceDetails: hiddenEvidenceDetailsSchema.optional(),
  languageItemsExplicit: z.literal(true).optional(),
  fieldDefaults: z.array(z.string().max(80)).max(30).optional(),
});
const resumeSchema = z.strictObject({
  id,
  name: z.string().max(500),
  color: z.enum(RESUME_COLORS).optional(),
  language,
  template: z.literal(CAREER_TEMPLATE),
  selection: z.array(selectionSchema).max(100),
  profileSelection: z.array(id).max(60).optional(),
  summaryIncluded: z.boolean().optional(),
  overrides: z.record(wordingOverrideKey, richTextSchema),
  layout: resumeLayoutSchema,
  /** Han glyph forms; omitted means automatic from the language tag. */
  hanForms: z.enum(HAN_FORM_SETTINGS).optional(),
  createdSectionIds: z.array(id).max(100).optional(),
});

export const presetSchema = z.strictObject({
  id,
  name: z
    .string()
    .min(1)
    .max(500)
    .refine((value) => !!value.trim(), "Enter a name."),
  template: z.literal(CAREER_TEMPLATE),
  layout: layoutSchema,
});
export const starterSectionSchema = sectionIdentitySchema
  .safeExtend({
    id,
    label: z
      .string()
      .min(1)
      .max(500)
      .refine((value) => !!value.trim(), "Enter a name."),
    hidden: z.boolean(),
    visibleFields: z.array(z.string().max(80)).max(30),
    entryRule: starterEntryRuleSchema.optional(),
  })
  .superRefine((section, ctx) => {
    const placementError = entryRuleError(
      section.kind,
      section.entryRule?.rule ?? "standard",
    );
    if (placementError)
      ctx.addIssue({
        code: "custom",
        path: ["entryRule"],
        message: placementError,
      });
    const colorError = fieldColorsError(
      section.kind,
      section.entryRule?.colors,
    );
    if (colorError)
      ctx.addIssue({
        code: "custom",
        path: ["entryRule", "colors"],
        message: colorError,
      });
    const weightError = fieldWeightsError(
      section.kind,
      section.entryRule?.weights,
    );
    if (weightError)
      ctx.addIssue({
        code: "custom",
        path: ["entryRule", "weights"],
        message: weightError,
      });
    if (
      new Set(section.visibleFields).size !== section.visibleFields.length ||
      section.visibleFields.some(
        (key) =>
          !(BUILTIN_FIELDS[section.kind] as readonly string[]).includes(key),
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["visibleFields"],
        message: "Choose distinct supported fields for this section.",
      });
  });
export const starterSchema = presetSchema.extend({
  sections: z
    .array(starterSectionSchema)
    .max(100)
    .refine(
      (sections) =>
        new Set(sections.map((section) => section.id)).size === sections.length,
      "Starter rows require distinct identities.",
    ),
  summaryIncluded: z.boolean(),
});

export const starterCreationSchema = z.strictObject({
  resume: resumeSchema,
  sections: z.array(sectionSchema).max(100),
  reviewedSections: z
    .array(
      z.strictObject({
        id,
        kind: z.enum(SECTION_KINDS),
        name: z.string().max(500),
        icon: z.enum(sectionIconIds),
        archived: z.boolean(),
      }),
    )
    .max(100)
    .optional(),
});

export const careerDocumentSchema = z
  .strictObject({
    template: z.literal(CAREER_TEMPLATE),
    languages: z
      .array(z.strictObject({ tag: language, active: z.boolean() }))
      .min(1),
    profile: z.strictObject({
      id,
      fields: z.array(fieldSchema).max(30),
      links: z.array(linkSchema).max(30),
    }),
    summary: z.strictObject({
      id,
      heading: wording.optional(),
      wording: z.record(language, richTextSchema),
    }),
    sections: z.array(sectionSchema).max(100),
    resumes: z.array(resumeSchema).max(120),
    starters: z.array(starterSchema).max(100),
    presets: z.array(presetSchema).max(100),
    defaults: layoutSchema,
  })
  .superRefine((document, ctx) => {
    const ids = new Set<string>();
    const languages = new Set<string>();
    const wordingIds = new Set<string>();
    const richIds = new Set([document.summary.id]);
    const allFields = [...document.profile.fields];
    const allLinks = [...document.profile.links];
    const wordings: Record<string, unknown>[] = [document.summary.wording];
    const addId = (value: string) => {
      if (ids.has(value))
        ctx.addIssue({
          code: "custom",
          message: `Duplicate identity: ${value}`,
        });
      ids.add(value);
    };
    const folded = new Set<string>();
    for (const item of document.languages) {
      // BCP 47 tags are case-insensitive; the stored spelling is kept for lookup.
      if (folded.has(item.tag.toLowerCase()))
        ctx.addIssue({ code: "custom", message: "Duplicate language." });
      folded.add(item.tag.toLowerCase());
      languages.add(item.tag);
    }
    const profileTypes: Record<string, string> = {
      fullName: "text",
      email: "email",
      phone: "phone",
      city: "text",
      country: "text",
    };
    if (
      document.profile.fields.length !== 5 ||
      new Set(document.profile.fields.map((field) => field.key)).size !== 5 ||
      document.profile.fields.some(
        (field) => profileTypes[field.key] !== field.type,
      )
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Profile must retain the supported fullName, email, phone, city, and country field shapes.",
      });
    addId(document.profile.id);
    addId(document.summary.id);
    wordingIds.add(document.summary.id);
    wordingIds.add(SUMMARY_HEADING);
    if (document.summary.heading) wordings.push(document.summary.heading);
    let count = 0;
    const certificationIds = new Set(
      document.sections
        .filter((section) => section.kind === "certifications")
        .flatMap((section) => section.entries.map((entry) => entry.id)),
    );
    for (const section of document.sections) {
      addId(section.id);
      wordingIds.add(section.id);
      wordings.push(section.heading);
      count += section.entries.length;
      for (const entry of section.entries) {
        addId(entry.id);
        if (entry.ongoing && section.kind !== "experience")
          ctx.addIssue({
            code: "custom",
            message: "Only Experience entries can be marked as current.",
          });
        allFields.push(...entry.fields);
        allLinks.push(...entry.links);
        const later = LATER_FIELDS[section.kind] ?? [];
        if (
          BUILTIN_FIELDS[section.kind].some(
            (key) =>
              !later.includes(key) &&
              !entry.fields.some((field) => field.key === key),
          )
        )
          ctx.addIssue({
            code: "custom",
            message:
              "Entries must retain their built-in fields; empty values are allowed.",
          });
        if (entry.evidence?.length) {
          if (section.kind !== "languages")
            ctx.addIssue({
              code: "custom",
              message:
                "Only language entries can attach tests or certificates.",
            });
          const attached = new Set<string>();
          for (const item of entry.evidence) {
            addId(item.id);
            if (!certificationIds.has(item.entryId))
              ctx.addIssue({
                code: "custom",
                message: `Attached test or certificate must be a certification: ${item.entryId}`,
              });
            if (attached.has(item.entryId))
              ctx.addIssue({
                code: "custom",
                message: "A certification can be attached to a language once.",
              });
            attached.add(item.entryId);
          }
        }
        const keys = new Set<string>();
        for (const field of entry.fields) {
          if (
            !(BUILTIN_FIELDS[section.kind] as readonly string[]).includes(
              field.key,
            )
          )
            ctx.addIssue({
              code: "custom",
              message: `Unsupported ${section.kind} field: ${field.key}`,
            });
          if (field.type !== builtinFieldType(field.key))
            ctx.addIssue({
              code: "custom",
              message: `Invalid built-in field type for ${field.key}.`,
            });
          if (keys.has(field.key))
            ctx.addIssue({
              code: "custom",
              message: `Duplicate field: ${field.key}`,
            });
          keys.add(field.key);
        }
        for (const achievement of entry.achievements) {
          addId(achievement.id);
          wordingIds.add(achievement.id);
          richIds.add(achievement.id);
          wordings.push(achievement.wording);
        }
      }
    }
    if (count > CAREER_ENTRY_LIMIT)
      ctx.addIssue({
        code: "custom",
        message: `A workspace supports up to ${CAREER_ENTRY_LIMIT.toLocaleString("en-US")} career entries.`,
      });
    for (const field of allFields) {
      addId(field.id);
      if (field.type === "text") wordingIds.add(field.id);
      wordings.push(field.wording);
    }
    for (const link of allLinks) {
      addId(link.id);
      wordingIds.add(link.id);
      wordings.push(link.label);
    }
    for (const values of wordings)
      for (const tag of Object.keys(values))
        if (!languages.has(tag))
          ctx.addIssue({
            code: "custom",
            message: `Unregistered wording language: ${tag}`,
          });
    for (const item of [...document.starters, ...document.presets])
      addId(item.id);
    for (const resume of document.resumes) {
      addId(resume.id);
      if (!languages.has(resume.language))
        ctx.addIssue({
          code: "custom",
          message: "Resume language is missing.",
        });
      checkWordingReferences(
        resume.overrides,
        (id) =>
          richIds.has(id) ? "rich" : wordingIds.has(id) ? "plain" : undefined,
        (message) => ctx.addIssue({ code: "custom", message }),
      );
      checkSelectionReferences(document, resume, (message) =>
        ctx.addIssue({ code: "custom", message }),
      );
      checkEntryLayouts(
        resume.layout.entryLayouts,
        document.sections,
        (message) => ctx.addIssue({ code: "custom", message }),
      );
    }
  });

/** Resume scopes supported by both explicit Save and browser preview. */
export type PreviewResumeScope =
  "resume-content" | "resume-wording" | "resume-layout";

const contentSchema = resumeSchema.pick({
  selection: true,
  profileSelection: true,
  summaryIncluded: true,
});

/** Check override identities and allowed formatting independently of inclusion.
 * @param overrides Validated wording values.
 * @param target Looks up the formatting capability of one career record.
 * @param issue Receives the message and offending record identity.
 * @returns No value.
 * @example checkWordingReferences(resume.overrides, targets.get.bind(targets), report)
 */
export function checkWordingReferences(
  overrides: CareerResume["overrides"],
  target: (id: string) => "rich" | "plain" | undefined,
  issue: (message: string, id: string) => void,
) {
  for (const [id, value] of Object.entries(overrides)) {
    const kind =
      id === CURRENT_ROLE_WORDING ||
      (CREDENTIAL_CAPTIONS as readonly string[]).includes(id)
        ? "plain"
        : target(id);
    if (!kind) issue(`Dangling wording customization: ${id}`, id);
    else if (kind === "plain" && typeof value !== "string")
      issue(
        "Inline formatting is supported only in summaries and achievement/detail prose.",
        id,
      );
  }
}

/** Check configured resume relationships against shared records.
 * @param document Shared records referenced by the configuration.
 * @param resume Resume to check.
 * @param issue Receives each validation message.
 * @returns No value.
 * @example checkSelectionReferences(document, resume, report)
 */
function checkSelectionReferences(
  document: Pick<CareerDocument, "sections" | "profile">,
  resume: CareerResume,
  issue: (message: string) => void,
) {
  if (resume.profileSelection) {
    const pool = [
      ...document.profile.fields.filter((field) => field.key !== "fullName"),
      ...document.profile.links,
    ];
    if (
      new Set(resume.profileSelection).size !==
        resume.profileSelection.length ||
      resume.profileSelection.some(
        (value) => !pool.some((item) => item.id === value),
      )
    )
      issue("Duplicate or dangling contact selection.");
  }
  if (
    resume.createdSectionIds &&
    (new Set(resume.createdSectionIds).size !==
      resume.createdSectionIds.length ||
      resume.createdSectionIds.some(
        (id) => !resume.selection.some((section) => section.sectionId === id),
      ))
  )
    issue(
      "Created-section provenance must reference distinct configured sections.",
    );
  const selectedSections = new Set<string>();
  for (const selected of resume.selection) {
    if (selectedSections.has(selected.sectionId))
      issue("Duplicate section selection.");
    selectedSections.add(selected.sectionId);
    if (
      new Set(selected.hiddenEntryIds).size !==
        (selected.hiddenEntryIds?.length ?? 0) ||
      selected.hiddenEntryIds?.some(
        (value) => !selected.entryIds.includes(value),
      )
    )
      issue("Hidden entries must retain their configured selection.");
    const section = document.sections.find(
      (item) => item.id === selected.sectionId,
    );
    if (!section) {
      issue("Dangling section selection.");
      continue;
    }
    if (selected.languageItemsExplicit && section.kind !== "languages")
      issue(
        "Only Languages can explicitly include language details and links.",
      );
    if (
      selected.fieldDefaults &&
      (new Set(selected.fieldDefaults).size !== selected.fieldDefaults.length ||
        selected.fieldDefaults.some(
          (key) =>
            !(BUILTIN_FIELDS[section.kind] as readonly string[]).includes(key),
        ))
    )
      issue("Invalid field defaults for section kind.");
    const entries = section.entries.filter((item) =>
      selected.entryIds.includes(item.id),
    );
    const pools = [
      section.entries.map((item) => item.id),
      entries.flatMap((item) => item.achievements.map((value) => value.id)),
      entries.flatMap((item) => item.fields.map((value) => value.id)),
      entries.flatMap((item) => item.links.map((value) => value.id)),
      entries.flatMap((item) => (item.evidence ?? []).map((value) => value.id)),
    ];
    if (
      selected.hiddenEvidenceDetails &&
      (section.kind !== "languages" ||
        Object.keys(selected.hiddenEvidenceDetails).some(
          (value) => !pools[4].includes(value),
        ))
    )
      issue(
        "Hidden attachment details must reference attachments owned by configured language entries.",
      );
    [
      selected.entryIds,
      selected.achievementIds,
      selected.fieldIds,
      selected.linkIds,
      selected.evidenceIds ?? [],
    ].forEach((values, index) => {
      if (
        new Set(values).size !== values.length ||
        values.some((value) => !pools[index].includes(value))
      )
        issue("Duplicate or dangling resume selection.");
    });
  }
}

/** Enforce archive restrictions on newly selected contacts.
 * @param document Profile containing the referenced contacts.
 * @param resume Committed resume and contact selection.
 * @param content Proposed selection.
 * @returns No value; throws if an archived contact would be newly selected.
 * @example checkContactArchive(document, resume, content)
 */
function checkContactArchive(
  document: Pick<CareerDocument, "profile">,
  resume: CareerResume,
  content: Pick<CareerResume, "profileSelection">,
) {
  if (
    content.profileSelection?.some(
      (value) =>
        document.profile.links.some(
          (link) => link.id === value && link.archived,
        ) &&
        !(
          resume.profileSelection ??
          document.profile.links
            .filter((link) => !link.archived)
            .map((link) => link.id)
        ).includes(value),
    )
  )
    throw new Error("Archived contacts are unavailable for new selections.");
}

/** Check whether a certification record, or its section, is archived.
 * @param document Shared career sections.
 * @param entryId Certification entry identity.
 * @returns {boolean} True when the record or its section is archived.
 * @example certificationArchived(document, attachment.entryId)
 */
export function certificationArchived(
  document: Pick<CareerDocument, "sections">,
  entryId: string,
): boolean {
  for (const section of document.sections) {
    const entry = section.entries.find((item) => item.id === entryId);
    if (entry) return section.archived || entry.archived;
  }
  return false;
}

/** Enforce archive restrictions on new selections and restored entries.
 * @param document Shared career sections.
 * @param resume Committed resume.
 * @param selected Proposed configured sections.
 * @returns No value; throws if archived content would be newly selected.
 * @example checkSelectionArchive(document, resume, selected)
 */
function checkSelectionArchive(
  document: Pick<CareerDocument, "sections">,
  resume: CareerResume,
  selected: CareerResume["selection"],
) {
  for (const selection of selected) {
    const section = document.sections.find(
      (item) => item.id === selection.sectionId,
    );
    const prior = resume.selection.find(
      (item) => item.sectionId === selection.sectionId,
    );
    const initializingLanguageItems =
      section?.kind === "languages" &&
      selection.languageItemsExplicit &&
      !prior?.languageItemsExplicit;
    const dormantLanguageItems =
      section?.kind === "languages" && !selection.languageItemsExplicit;
    if (section?.archived && !selection.hidden && (!prior || prior.hidden))
      throw new Error("Archived sections are unavailable for new selections.");
    if (
      selection.entryIds.some(
        (value) =>
          !selection.hiddenEntryIds?.includes(value) &&
          prior?.hiddenEntryIds?.includes(value) &&
          (section?.archived ||
            section?.entries.some(
              (entry) => entry.id === value && entry.archived,
            )),
      )
    )
      throw new Error("Archived entries are unavailable for new selections.");
    for (const entryId of selection.entryIds)
      if (
        !prior?.entryIds.includes(entryId) &&
        (section?.archived ||
          section?.entries.find((entry) => entry.id === entryId)?.archived)
      )
        throw new Error("Archived content is unavailable for new selections.");
    for (const entry of section?.entries ?? []) {
      if (
        (!dormantLanguageItems &&
          (selection.achievementIds.some(
            (value) =>
              (initializingLanguageItems ||
                !prior?.achievementIds.includes(value)) &&
              entry.achievements.some(
                (item) => item.id === value && item.archived,
              ),
          ) ||
            selection.linkIds.some(
              (value) =>
                (initializingLanguageItems ||
                  !prior?.linkIds.includes(value)) &&
                entry.links.some((item) => item.id === value && item.archived),
            ))) ||
        (selection.evidenceIds ?? []).some(
          (value) =>
            !prior?.evidenceIds?.includes(value) &&
            entry.evidence?.some(
              (item) =>
                item.id === value &&
                (item.archived ||
                  certificationArchived(document, item.entryId)),
            ),
        )
      )
        throw new Error("Archived content is unavailable for new selections.");
    }
  }
}

/** Parse and apply one resume scope without validating unrelated workspace data.
 * @param document The profile and sections referenced by the scope.
 * @param resume Committed resume.
 * @param scope The editable resume scope.
 * @param values Raw form values.
 * @param layoutOwners Identity projection used to validate section and entry references.
 * @returns A validated scope patch; invalid values or new archived selections throw.
 * @example previewResumeScope(document, resume, "resume-layout", values)
 */
export function previewResumeScope(
  document: Pick<CareerDocument, "profile" | "sections">,
  resume: CareerResume,
  scope: PreviewResumeScope,
  values: unknown,
  layoutOwners: Parameters<typeof checkEntryLayouts>[1] = document.sections,
): Partial<CareerResume> {
  if (scope === "resume-wording")
    return { overrides: resumeSchema.shape.overrides.parse(values) };
  if (scope === "resume-layout") {
    const layout = resumeLayoutSchema.parse(values);
    const {
      defaults,
      entryLayouts: _entryLayouts,
      ...appearance
    } = resume.layout;
    void _entryLayouts;
    checkEntryLayouts(layout.entryLayouts, layoutOwners, (message) => {
      throw new Error(message);
    });
    return {
      layout: {
        ...layout,
        ...(layout.entryLayouts && {
          entryLayouts: normalizeEntryLayouts(layout.entryLayouts),
        }),
        defaults: layout.defaults ?? defaults ?? appearance,
      },
    };
  }
  const content = contentSchema.parse(values);
  checkContactArchive(document, resume, content);
  checkSelectionArchive(document, resume, content.selection);
  checkSelectionReferences(
    document,
    { ...resume, ...content, profileSelection: content.profileSelection },
    (message) => {
      throw new Error(message);
    },
  );
  return {
    selection: content.selection,
    profileSelection: content.profileSelection,
    summaryIncluded: content.summaryIncluded,
  };
}

export const workspaceEnvelopeSchema = z.strictObject({
  format: z.literal("verso.workspace"),
  schemaVersion: z.literal(2),
  /** Portable artifacts name the one supported content format. */
  template: z.literal(CAREER_TEMPLATE),
  exportedAt: z.iso.datetime(),
  workspaceId: id,
  document: careerDocumentSchema,
});
export const draftSchema = z.strictObject({
  draftId: id,
  draftVersion: z.number().int().positive(),
  workspaceId: id,
  scope: z
    .string()
    .max(370)
    .regex(
      /^(profile|summary|languages|defaults|sections|(entry|section|entries|selection|new-section|resume|resume-details|resume-content|resume-wording|resume-layout|preset|starter|starter-create|language-evidence)\/[A-Za-z0-9_-]{1,120}|new-entry\/[A-Za-z0-9_-]{1,120}\/[A-Za-z0-9_-]{1,120})$/,
      "Unsupported editing scope.",
    ),
  baseline: z.unknown(),
  baselineRevision: z.number().int().nonnegative(),
  generation: z.number().int().nonnegative(),
  values: z.unknown(),
  operationId: id.optional(),
  fingerprint: z.string().max(DRAFT_BYTES).optional(),
  automaticResumeId: id.optional(),
  wordingLanguage: language.optional(),
  /** Time this version was last written to recovery; absent in older format-1 files. */
  updatedAt: z.iso.datetime().optional(),
});
export const recoveryEnvelopeSchema = z.strictObject({
  format: z.literal("verso.recovery"),
  schemaVersion: z.literal(1),
  template: z.literal(CAREER_TEMPLATE),
  exportedAt: z.iso.datetime(),
  sourceWorkspaceId: id,
  drafts: z.array(draftSchema),
});

/** A stored workspace in a format this release does not support. Nothing was
 * written; the identity, when known, lets the owner delete it after review. */
export class UnsupportedWorkspaceError extends Error {
  /** Template version the stored resumes or starters name, when present. */
  readonly template: string | undefined;
  /** Stored identity, attached by the storage layer that read the workspace. */
  identity?: { workspaceId: string; revision: number; generation: number };
  /** The stored document as read, for an optional raw download. */
  document?: unknown;

  constructor(template: string | undefined) {
    super(
      `This workspace uses an unsupported format${template ? ` (${template})` : ""}. This release supports ${CAREER_TEMPLATE} only, with no conversion. Your stored data was not changed.`,
    );
    this.name = "UnsupportedWorkspaceError";
    this.template = template;
  }
}

/** Find a template version that differs from the supported one, if any.
 * @param value Untrusted document.
 * @returns {string | undefined} The first unsupported template identity, "unknown" for an unmarked document, or undefined when the identities are current.
 * @example olderFormat({ resumes: [{ template: "yabuki-reference@1.0.3" }] })
 */
function olderFormat(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ["resumes", "starters", "presets"])
    for (const item of Array.isArray(record[key]) ? record[key] : [])
      if (
        item &&
        typeof item === "object" &&
        "template" in item &&
        item.template !== CAREER_TEMPLATE
      )
        return String(item.template);
  if (record.template !== CAREER_TEMPLATE)
    return typeof record.template === "string" ? record.template : "unknown";
  return undefined;
}

/** Validate a schema-2 document including its serialized byte ceiling.
 * @param value Untrusted document.
 * @returns {CareerDocument} Validated document; throws on malformed values/references or capacity overflow.
 * @example validateDocument(createCareerDocument())
 */
export function validateDocument(value: unknown): CareerDocument {
  if (
    new TextEncoder().encode(JSON.stringify(value)).byteLength > WORKSPACE_BYTES
  )
    throw new Error(`Workspace exceeds ${mib(WORKSPACE_BYTES)}.`);
  const result = careerDocumentSchema.safeParse(value);
  if (!result.success) {
    const older = olderFormat(value);
    if (older) throw new UnsupportedWorkspaceError(older);
    if (
      value &&
      typeof value === "object" &&
      "defaults" in value &&
      !layoutSchema.safeParse(value.defaults).success
    )
      throw new UnsupportedWorkspaceError(undefined);
    throw result.error;
  }
  return result.data;
}

/** Parse portable workspace or recovery JSON without mutating storage.
 * @param source UTF-8 JSON text.
 * @param kind Required envelope format.
 * @returns Validated envelope, preserving malformed field values inside bounded recovery drafts; throws on rejection.
 * @example parsePortable(json, "workspace")
 */
export function parsePortable(source: string, kind: "workspace" | "recovery") {
  const bytes = new TextEncoder().encode(source).byteLength;
  if (bytes > (kind === "workspace" ? WORKSPACE_BYTES : RECOVERY_BYTES))
    throw new Error("Import exceeds its byte limit.");
  const value: unknown = JSON.parse(source);
  const template =
    value && typeof value === "object" && "template" in value
      ? String(value.template)
      : undefined;
  if (template !== CAREER_TEMPLATE)
    throw new Error(
      `This file uses an unsupported format${template ? ` (${template})` : ""}. This release imports ${CAREER_TEMPLATE} files only. Nothing was imported.`,
    );
  if (kind === "workspace") {
    const result = workspaceEnvelopeSchema
      .omit({ document: true })
      .extend({ document: z.unknown() })
      .parse(value);
    return { ...result, document: validateDocument(result.document) };
  }
  const result = recoveryEnvelopeSchema.parse(value);
  const ids = new Set<string>();
  for (const draft of result.drafts) {
    if (ids.has(draft.draftId)) throw new Error("Duplicate draft identity.");
    ids.add(draft.draftId);
    checkRecoveryEntryRecipes(draft);
    if (
      new TextEncoder().encode(JSON.stringify(draft)).byteLength > DRAFT_BYTES
    )
      throw new Error(
        `A recovery draft exceeds ${mib(DRAFT_BYTES)}; keep the source and export explicit chunks.`,
      );
  }
  return result;
}

/** Reject unsupported recipe structures during portable recovery import.
 * @param draft Parsed recovery metadata with untrusted scope values and baseline.
 * @returns No value. Throws for an invalid recipe extension, while leaving other draft fields recoverable.
 * @example checkRecoveryEntryRecipes(draft)
 */
function checkRecoveryEntryRecipes(draft: CareerDraft) {
  const scope = draft.scope.split("/")[0];
  const record = (value: unknown) =>
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : undefined;
  for (const value of [draft.baseline, draft.values]) {
    const item = record(value);
    // Only the edited values may hold an unfinished link gap.
    const layoutsSchema =
      value === draft.values ? entryLayoutsDraftSchema : entryLayoutsSchema;
    const layout =
      scope === "defaults" || scope === "resume-layout"
        ? item
        : scope === "starter-create"
          ? record(record(item?.resume)?.layout)
          : ["resume", "preset", "starter"].includes(scope)
            ? record(item?.layout)
            : undefined;
    if (layout) {
      layoutsSchema.optional().parse(layout.entryLayouts);
      reusableEntryRulesSchema.optional().parse(layout.entryRules);
      reusableEntryRulesSchema
        .optional()
        .parse(record(layout.defaults)?.entryRules);
    }
    if (scope === "starter" && Array.isArray(item?.sections))
      for (const section of item.sections) {
        const entryRule = starterEntryRuleSchema
          .optional()
          .parse(record(section)?.entryRule);
        const kind = z.enum(SECTION_KINDS).safeParse(record(section)?.kind);
        const error =
          kind.success &&
          (fieldColorsError(kind.data, entryRule?.colors) ??
            fieldWeightsError(kind.data, entryRule?.weights));
        if (error) throw new Error(error);
      }
  }
}

/** Editable starting headings for a new workspace's first language, when known.
 * Other languages start empty; Wording lists them under Required headings. */
const SEEDED_HEADINGS: Record<string, Record<string, string>> = {
  "en-US": {
    summary: "About me",
    experience: "Experience",
    projects: "Projects",
    education: "Education",
    skills: "Skills",
    certifications: "Certifications",
  },
  "pt-BR": {
    summary: "Sobre mim",
    experience: "Experiência",
    projects: "Projetos",
    education: "Formação",
    skills: "Competências",
    certifications: "Certificações",
  },
};

/** Create a clean language-agnostic schema-2 workspace with no mandatory counterpart.
 * @param tag Initial canonical content language, defaulting to en-US.
 * @returns {CareerDocument} Empty career data and independent portable configuration.
 * @example createCareerDocument("pt-BR")
 */
export function createCareerDocument(tag = "en-US"): CareerDocument {
  return validateDocument({
    template: CAREER_TEMPLATE,
    languages: [{ tag, active: true }],
    profile: {
      id: crypto.randomUUID(),
      fields: ["fullName", "email", "phone", "city", "country"].map((key) => ({
        id: crypto.randomUUID(),
        key,
        type: key === "email" ? "email" : key === "phone" ? "phone" : "text",
        fact: "",
        wording: {},
      })),
      links: [],
    },
    summary: {
      id: crypto.randomUUID(),
      heading: SEEDED_HEADINGS[tag]
        ? { [tag]: SEEDED_HEADINGS[tag].summary }
        : {},
      wording: {},
    },
    sections: (
      [
        "experience",
        "projects",
        "education",
        "skills",
        "certifications",
      ] as const
    ).map((kind) => ({
      id: crypto.randomUUID(),
      kind,
      icon: defaultSectionIcons[kind],
      name: kind[0].toUpperCase() + kind.slice(1),
      heading: SEEDED_HEADINGS[tag]
        ? { [tag]: SEEDED_HEADINGS[tag][kind] }
        : {},
      archived: false,
      entries: [],
    })),
    resumes: [],
    starters: [],
    presets: [],
    defaults: structuredClone(appLayoutDefaults),
  });
}

/** Create an entry with stable built-in field identities and empty wording.
 * @param kind Supported career section kind.
 * @returns {CareerEntry} Independent entry, not selected by any resume.
 * @example createEntry("experience")
 */
export function createEntry(kind: CareerSection["kind"]): CareerEntry {
  return {
    id: crypto.randomUUID(),
    name: "",
    archived: false,
    fields: BUILTIN_FIELDS[kind].map((key) => ({
      id: crypto.randomUUID(),
      key,
      type: builtinFieldType(key),
      fact: "",
      wording: {},
    })),
    achievements: [],
    links: [],
  };
}

/** Duplicate a career entry with independent nested identities and unchanged content.
 * @param entry Source career entry.
 * @returns {CareerEntry} Deep copy with fresh entry/field/achievement/link IDs and no resume selections.
 * @example duplicateEntry(entry)
 */
export function duplicateEntry(entry: CareerEntry): CareerEntry {
  return {
    ...structuredClone(entry),
    id: crypto.randomUUID(),
    name: `${entry.name} copy`,
    fields: entry.fields.map((field) => ({
      ...structuredClone(field),
      id: crypto.randomUUID(),
    })),
    achievements: entry.achievements.map((item) => ({
      ...structuredClone(item),
      id: crypto.randomUUID(),
    })),
    links: entry.links.map((item) => ({
      ...structuredClone(item),
      id: crypto.randomUUID(),
    })),
    ...(entry.evidence && {
      evidence: entry.evidence.map((item) => ({
        ...item,
        id: crypto.randomUUID(),
      })),
    }),
  };
}

/** Read one exact editing scope without coupling order to wording.
 * @param document Current committed document.
 * @param scope Supported exact scope path; whole-document Save is never supported.
 * @returns {unknown} Scope values, null for a new identity, or undefined for a missing/unsupported target.
 * @example readScope(document, `entries/${section.id}`) // ordered IDs only
 */
export function readScope(document: CareerDocument, scope: string): unknown {
  if (scope === "profile") return document.profile;
  if (scope === "summary") return document.summary;
  if (scope === "languages") return document.languages;
  if (scope === "defaults") return document.defaults;
  if (scope === "sections")
    return document.sections.map((section) => section.id);
  if (/^archive-(entry|section)\/[A-Za-z0-9_-]{1,120}$/.test(scope)) {
    const [kind, id] = scope.split("/");
    return kind === "archive-section"
      ? document.sections.find((section) => section.id === id)?.archived
      : document.sections
          .flatMap((section) => section.entries)
          .find((entry) => entry.id === id)?.archived;
  }
  if (
    !/^(entry|section|entries|selection|new-section|resume|resume-details|resume-content|resume-wording|resume-layout|preset|starter|starter-create|language-evidence)\/[A-Za-z0-9_-]{1,120}$|^new-entry\/[A-Za-z0-9_-]{1,120}\/[A-Za-z0-9_-]{1,120}$/.test(
      scope,
    )
  )
    return undefined;
  const [kind, target, child] = scope.split("/");
  if (kind === "preset" || kind === "starter")
    return (
      document[kind === "preset" ? "presets" : "starters"].find(
        (item) => item.id === target,
      ) ?? null
    );
  if (kind === "starter-create") return readStarterCreation(document, target);
  if (kind === "language-evidence")
    return readLanguageEvidence(document, target);
  if (kind.startsWith("resume")) {
    const resume = document.resumes.find((item) => item.id === target);
    if (kind === "resume") return resume ?? null;
    if (!resume) return undefined;
    if (kind === "resume-details")
      return {
        name: resume.name,
        color: resume.color ?? "indigo",
        hanForms: resume.hanForms ?? "automatic",
      };
    if (kind === "resume-wording") return resume.overrides;
    if (kind === "resume-layout") return resume.layout;
    if (kind === "resume-content")
      return {
        selection: resume.selection,
        profileSelection: resume.profileSelection,
        summaryIncluded: resume.summaryIncluded,
      };
  }
  if (kind === "selection")
    return document.resumes.find((item) => item.id === target)?.selection;
  const section = document.sections.find((item) => item.id === target);
  if (kind === "entries") return section?.entries.map((entry) => entry.id);
  if (kind === "new-entry")
    return section
      ? (section.entries.find((entry) => entry.id === child) ?? null)
      : undefined;
  if (kind === "entry")
    return document.sections
      .flatMap((item) => item.entries)
      .find((entry) => entry.id === target);
  if (kind === "section" || kind === "new-section") {
    if (!section) return kind === "new-section" ? null : undefined;
    return {
      id: section.id,
      kind: section.kind,
      icon: section.icon,
      name: section.name,
      heading: section.heading,
      archived: section.archived,
    };
  }
  return undefined;
}

/** Require all previous shared identities and field definitions to survive an edit.
 * @param before Existing nested shared records.
 * @param after Proposed nested shared records.
 * @returns {void} No value; throws if existing content is deleted or field meaning changes.
 * @example retainIdentities(entry.links, draft.links)
 */
function retainIdentities(
  before: { id: string; key?: string; type?: string }[],
  after: { id: string; key?: string; type?: string }[],
): void {
  for (const item of before) {
    const next = after.find((value) => value.id === item.id);
    if (!next)
      throw new Error(
        "Archive shared content instead of removing or changing its identity.",
      );
    if (item.key !== next.key || item.type !== next.type)
      throw new Error("Built-in field identity, key, and type cannot change.");
  }
}

/** Reorder identities without replacing their latest content.
 * @param items Latest committed records.
 * @param values Proposed ordered identities.
 * @returns Records in requested order; throws on missing, duplicate, added, or removed identities.
 * @example reorderRecords(section.entries, orderedIds)
 */
function reorderRecords<T extends { id: string }>(
  items: T[],
  values: unknown,
): T[] {
  const order = z.array(id).parse(values);
  if (
    order.length !== items.length ||
    new Set(order).size !== order.length ||
    order.some((value) => !items.some((item) => item.id === value))
  )
    throw new Error("Order must retain every existing identity exactly once.");
  return order.map((value) => items.find((item) => item.id === value)!);
}

/** Apply a whitelisted editing scope, preserving unrelated changes and archive-only identities.
 * @param document Latest committed document.
 * @param scope Exact supported editing scope. Replacement uses a separate reviewed transaction.
 * @param values Proposed scope values.
 * @returns {CareerDocument} Validated immutable document; throws on malformed input, deletion, identity drift, or missing target.
 * @example applyScope(document, "summary", summaryDraft)
 */
export function applyScope(
  document: CareerDocument,
  scope: string,
  values: unknown,
): CareerDocument {
  const baseline = readScope(document, scope);
  if (baseline === undefined)
    throw new Error(
      "Unsupported scope or original record missing. Restore as new or export recovery.",
    );
  // Copy the branches this operation can replace. Wording strings are immutable;
  // copying all of them before full validation duplicates near-capacity content.
  const next = {
    ...document,
    sections: document.sections.map((section) => ({
      ...section,
      entries: [...section.entries],
    })),
    resumes: document.resumes.map((resume) => ({ ...resume })),
  };
  const [kind, target, child] = scope.split("/");
  if (kind === "archive-section" || kind === "archive-entry") {
    const archived = z.boolean().parse(values);
    for (const section of next.sections) {
      if (kind === "archive-section" && section.id === target)
        section.archived = archived;
      if (kind === "archive-entry") {
        section.entries = section.entries.map((entry) =>
          entry.id === target ? { ...entry, archived } : entry,
        );
      }
    }
    return validateDocument(next);
  }
  if (kind === "starter-create")
    return applyStarterCreation(document, target, values);
  if (kind === "language-evidence")
    return applyLanguageEvidence(document, target, values);
  if (kind === "preset" || kind === "starter") {
    const key = kind === "preset" ? "presets" : "starters";
    const records = [...document[key]];
    const index = records.findIndex((item) => item.id === target);
    if (values === null) {
      if (index >= 0) records.splice(index, 1);
    } else {
      const item = (kind === "preset" ? presetSchema : starterSchema).parse(
        values,
      );
      if (item.id !== target) throw new Error("Identity must match its scope.");
      if (index < 0) records.push(item);
      else records[index] = item;
    }
    return validateDocument({ ...document, [key]: records });
  }
  if (kind === "resume-layout") {
    const resume = next.resumes.find((item) => item.id === target)!;
    Object.assign(
      resume,
      previewResumeScope(document, resume, "resume-layout", values),
    );
  } else if (kind === "resume") {
    if (values === null)
      next.resumes = next.resumes.filter((item) => item.id !== target);
    else {
      if (baseline !== null)
        throw new Error(
          "Existing resumes can only be changed through their editing scopes.",
        );
      const resume = resumeSchema.parse(values);
      if (resume.id !== target)
        throw new Error("Resume identity must match its scope.");
      next.resumes.push(resume);
    }
  } else if (kind === "resume-details") {
    const details = resumeSchema
      .pick({ name: true, color: true, hanForms: true })
      .parse(values);
    Object.assign(
      next.resumes.find((item) => item.id === target)!,
      details,
    );
  } else if (kind === "resume-wording") {
    const resume = next.resumes.find((item) => item.id === target)!;
    resume.overrides = resumeSchema.shape.overrides.parse(values);
  } else if (kind === "resume-content") {
    const original = document.resumes.find((item) => item.id === target)!;
    Object.assign(
      next.resumes.find((item) => item.id === target)!,
      previewResumeScope(document, original, "resume-content", values),
    );
  } else if (scope === "profile") {
    const profile = careerDocumentSchema.shape.profile.parse(values);
    if (profile.id !== document.profile.id)
      throw new Error("Profile identity cannot change.");
    retainIdentities(document.profile.fields, profile.fields);
    retainIdentities(document.profile.links, profile.links);
    next.profile = profile;
  } else if (scope === "summary") {
    const summary = careerDocumentSchema.shape.summary.parse(values);
    if (summary.id !== document.summary.id)
      throw new Error("Summary identity cannot change.");
    next.summary = summary;
  } else if (scope === "defaults") {
    next.defaults = layoutSchema.parse(values);
  } else if (scope === "languages") {
    const languages = careerDocumentSchema.shape.languages.parse(values);
    if (
      document.languages.some(
        (item) => !languages.some((value) => value.tag === item.tag),
      )
    )
      throw new Error("Deactivate languages instead of erasing them.");
    next.languages = languages;
  } else if (scope === "sections")
    next.sections = reorderRecords(next.sections, values);
  else if (kind === "new-section") {
    if (baseline !== null) throw new Error("Section identity already exists.");
    const properties = sectionPropertiesSchema.parse(values);
    if (properties.id !== target)
      throw new Error("New section identity must match its scope.");
    next.sections.push({ ...properties, entries: [] });
  } else if (kind === "selection") {
    const resume = next.resumes.find((item) => item.id === target)!;
    const selected = z.array(selectionSchema).max(100).parse(values);
    checkSelectionArchive(document, resume, selected);
    resume.selection = selected;
  } else if (kind === "entry") {
    for (const section of next.sections) {
      const index = section.entries.findIndex((entry) => entry.id === target);
      if (index >= 0) {
        const entry = entrySchema.parse(values);
        const original = section.entries[index];
        if (entry.id !== target)
          throw new Error("Entry identity cannot change.");
        retainIdentities(original.fields, entry.fields);
        retainIdentities(original.achievements, entry.achievements);
        retainIdentities(original.links, entry.links);
        retainIdentities(original.evidence ?? [], entry.evidence ?? []);
        if (
          original.evidence?.some(
            (item) =>
              entry.evidence?.find((next) => next.id === item.id)?.entryId !==
              item.entryId,
          )
        )
          throw new Error("An attachment cannot change its certification.");
        for (const attachment of entry.evidence ?? []) {
          const previous = original.evidence?.find(
            (item) => item.id === attachment.id,
          );
          if (
            !attachment.archived &&
            (!previous || previous.archived) &&
            certificationArchived(document, attachment.entryId)
          )
            throw new Error("Restore the certification before attaching it.");
        }
        section.entries[index] = entry;
      }
    }
  } else {
    const section = next.sections.find((item) => item.id === target)!;
    if (kind === "entries")
      section.entries = reorderRecords(section.entries, values);
    if (kind === "section") {
      const properties = sectionPropertiesSchema.parse(values);
      if (properties.id !== section.id || properties.kind !== section.kind)
        throw new Error("Section identity and kind cannot change.");
      Object.assign(section, properties);
    }
    if (kind === "new-entry") {
      if (baseline !== null) throw new Error("Entry identity already exists.");
      const entry = entrySchema.parse(values);
      if (entry.id !== child)
        throw new Error("New entry identity must match its scope.");
      section.entries.push(entry);
    }
  }
  return validateDocument(next);
}

/** Read a composite creation without unrelated workspace content.
 * @param document Committed workspace.
 * @param target New resume ID.
 * @returns {unknown} Resume and its created sections, or null before creation.
 * @example readStarterCreation(document, "resume-id")
 */
function readStarterCreation(
  document: CareerDocument,
  target: string,
): unknown {
  const resume = document.resumes.find((item) => item.id === target);
  if (!resume) return null;
  return {
    resume,
    sections: document.sections.filter((section) =>
      resume.createdSectionIds?.includes(section.id),
    ),
  };
}

/** Apply or reverse one atomic starter creation while retaining shared identities.
 * @param document Current committed workspace.
 * @param target Stable resume ID.
 * @param values Prepared creation or null for undo.
 * @returns {CareerDocument} Validated workspace; throws on stale mappings or changed identities.
 * @example applyStarterCreation(document, request.resume.id, request)
 */
function applyStarterCreation(
  document: CareerDocument,
  target: string,
  values: unknown,
): CareerDocument {
  const prior = document.resumes.find((item) => item.id === target);
  if (values === null)
    return validateDocument({
      ...document,
      resumes: document.resumes.filter((item) => item.id !== target),
      sections: document.sections.map((section) =>
        prior?.createdSectionIds?.includes(section.id)
          ? { ...section, archived: true }
          : section,
      ),
    });
  if (prior) throw new Error("Resume already exists.");
  const input = starterCreationSchema.parse(values);
  if (
    input.resume.selection.some(
      (selection) =>
        selection.entryIds.length ||
        selection.fieldIds.length ||
        selection.achievementIds.length ||
        selection.linkIds.length ||
        selection.evidenceIds?.length ||
        selection.hiddenEvidenceDetails,
    ) ||
    (input.resume.profileSelection?.length ?? 0) > 0 ||
    Object.keys(input.resume.overrides).length
  )
    throw new Error(
      "Starter creation cannot copy content selections or custom wording.",
    );
  if (
    input.resume.id !== target ||
    JSON.stringify(input.resume.createdSectionIds ?? []) !==
      JSON.stringify(input.sections.map((section) => section.id))
  )
    throw new Error("Creation identities must match.");
  for (const reviewed of input.reviewedSections ?? []) {
    const current = document.sections.find((item) => item.id === reviewed.id);
    if (
      !current ||
      Object.entries(reviewed).some(
        ([key, value]) => current[key as keyof typeof current] !== value,
      )
    )
      throw new Error(
        "A reviewed section changed. Review mappings again; no content was created.",
      );
  }
  const sections = [...document.sections];
  for (const section of input.sections) {
    const index = sections.findIndex((item) => item.id === section.id);
    if (
      section.entries.length ||
      Object.keys(section.heading).length ||
      section.archived
    )
      throw new Error("Starter creation accepts empty active structure only.");
    if (index < 0) sections.push(section);
    else {
      if (
        !sections[index].archived ||
        JSON.stringify({ ...sections[index], archived: false }) !==
          JSON.stringify(section)
      )
        throw new Error(
          "Created section changed; reconcile before retrying history.",
        );
      sections[index] = { ...sections[index], archived: false };
    }
  }
  for (const selection of input.resume.selection)
    if (sections.find((item) => item.id === selection.sectionId)?.archived)
      throw new Error(
        "A reviewed section was archived. Review mappings again.",
      );
  return validateDocument({
    ...document,
    sections,
    resumes: [...document.resumes, input.resume],
  });
}

export const languageEvidenceSchema = z.strictObject({
  languageEntryId: id,
  sectionId: id,
  attachmentId: id,
  entry: entrySchema,
});

/** Read a certification created for a language entry together with its attachment.
 * @param document Committed workspace.
 * @param target Certification entry ID.
 * @returns {unknown} Creation record, null before creation, or undefined when the certification exists without an attachment.
 * @example readLanguageEvidence(document, "certification-id")
 */
function readLanguageEvidence(
  document: CareerDocument,
  target: string,
): unknown {
  const section = document.sections.find(
    (item) =>
      item.kind === "certifications" &&
      item.entries.some((entry) => entry.id === target),
  );
  if (!section) return null;
  for (const owner of document.sections)
    for (const entry of owner.entries) {
      const attachment = entry.evidence?.find(
        (item) => item.entryId === target,
      );
      if (attachment)
        return {
          languageEntryId: entry.id,
          sectionId: section.id,
          attachmentId: attachment.id,
          entry: section.entries.find((item) => item.id === target)!,
        };
    }
  return undefined;
}

/** Create a certification and attach it to a language entry in one transaction,
 * or reverse/repeat that creation from history.
 * @param document Current committed workspace.
 * @param target Stable certification entry ID.
 * @param values Prepared creation, or null for undo (archives both records).
 * @returns {CareerDocument} Validated workspace; throws on stale or invalid targets.
 * @example applyLanguageEvidence(document, request.entry.id, request)
 */
function applyLanguageEvidence(
  document: CareerDocument,
  target: string,
  values: unknown,
): CareerDocument {
  const current = readLanguageEvidence(document, target) as z.infer<
    typeof languageEvidenceSchema
  > | null;
  const update = (archived: boolean, record: typeof current) =>
    document.sections.map((section) => ({
      ...section,
      entries: section.entries.map((entry) =>
        entry.id === target
          ? { ...entry, archived }
          : entry.id === record!.languageEntryId
            ? {
                ...entry,
                evidence: entry.evidence!.map((item) =>
                  item.id === record!.attachmentId
                    ? { ...item, archived }
                    : item,
                ),
              }
            : entry,
      ),
    }));
  if (values === null) {
    if (!current) throw new Error("The created certification is missing.");
    return validateDocument({ ...document, sections: update(true, current) });
  }
  const input = languageEvidenceSchema.parse(values);
  if (input.entry.id !== target || input.entry.archived)
    throw new Error("Creation identities must match.");
  if (current) {
    if (
      !current.entry.archived ||
      current.sectionId !== input.sectionId ||
      current.attachmentId !== input.attachmentId ||
      current.languageEntryId !== input.languageEntryId ||
      JSON.stringify({ ...current.entry, archived: false }) !==
        JSON.stringify(input.entry)
    )
      throw new Error(
        "The certification changed; reconcile before retrying history.",
      );
    return validateDocument({ ...document, sections: update(false, current) });
  }
  const destination = document.sections.find(
    (item) => item.id === input.sectionId,
  );
  if (
    !destination ||
    destination.kind !== "certifications" ||
    destination.archived
  )
    throw new Error("Choose an active Certifications section.");
  const owner = document.sections.find(
    (section) =>
      section.kind === "languages" &&
      section.entries.some((entry) => entry.id === input.languageEntryId),
  );
  if (!owner) throw new Error("Save the language before adding a test.");
  return validateDocument({
    ...document,
    sections: document.sections.map((section) => ({
      ...section,
      entries:
        section.id === destination.id
          ? [...section.entries, input.entry]
          : section.entries.map((entry) =>
              entry.id === input.languageEntryId
                ? {
                    ...entry,
                    evidence: [
                      ...(entry.evidence ?? []),
                      {
                        id: input.attachmentId,
                        entryId: target,
                        archived: false,
                      },
                    ],
                  }
                : entry,
            ),
    })),
  });
}
