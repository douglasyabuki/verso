import { credentialCaptions } from "@/lib/career/credential-captions";
import { resolveEvidenceDetails } from "@/lib/career/evidence-details";
import { careerFieldLabel } from "@/lib/career/labels";
import { layoutFromPreset } from "@/lib/career/layout";
import { destinationKey } from "@/lib/career/link-icons";
import { certificationArchived } from "@/lib/career/model";
import { CAREER_TERMS, sectionFieldLabel } from "@/lib/career/terminology";
import type { RichText } from "@/lib/career/wording";
import { wordingText } from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerEntry,
  CareerLink,
  CareerResume,
  CareerSection,
} from "@/types-and-constants/career";
import {
  CAREER_TEMPLATE,
  CREDENTIAL_CAPTIONS,
  CURRENT_ROLE_LABEL,
  CURRENT_ROLE_WORDING,
  SUMMARY_HEADING,
} from "@/types-and-constants/career";
import type { SectionIconId } from "@/types-and-constants/section-icons";

export type ResumeContent = Pick<
  CareerResume,
  "selection" | "profileSelection" | "summaryIncluded"
>;

export type ResumeFieldOwner =
  CareerSection["kind"] | "profile" | "summary" | "resume";
export type ResumeWordingField = {
  owner: ResumeFieldOwner;
  icon?: SectionIconId;
  id: string;
  label: string;
  /** Label within its card or entry, e.g. "Title" or "Achievement 2". */
  shortLabel: string;
  /** `profile`, `summary`, or the owning section ID. */
  groupId: string;
  entryId?: string;
  archived: boolean;
  shared: RichText;
  rich: boolean;
  destination: string;
};

export type ResumeWordingRow = ResumeWordingField & { included: boolean };

export type ResumeWordingEntryGroup = {
  id: string;
  label: string;
  archived: boolean;
  included: boolean;
  destination: string;
  rows: ResumeWordingRow[];
};

export type ResumeWordingGroup = {
  id: string;
  owner: ResumeFieldOwner;
  icon?: SectionIconId;
  label: string;
  archived: boolean;
  included: boolean;
  destination: string;
  rows: ResumeWordingRow[];
  entries: ResumeWordingEntryGroup[];
};

/** Create an independent, deliberately unselected resume without copying career records.
 * @param document Workspace providing document defaults.
 * @param language Active destination language.
 * @returns {CareerResume} New identity with required name only and no custom wording.
 * @example createResume(document, "en-US")
 */
export function createResume(
  document: CareerDocument,
  language: string,
): CareerResume {
  if (!document.languages.some((item) => item.tag === language && item.active))
    throw new Error("Choose an active content language.");
  return {
    id: crypto.randomUUID(),
    name: "",
    color: "indigo",
    language,
    template: CAREER_TEMPLATE,
    selection: [],
    profileSelection: [],
    summaryIncluded: false,
    overrides: {},
    layout: layoutFromPreset(document.defaults, document.sections),
  };
}

/** Include details for entries that become selected for the first time, retaining prior explicit choices.
 * @param section Shared section supplying entries and their detail identities.
 * @param selection Current resume configuration; entries already in `entryIds` are not new.
 * @param ids Next visible entry IDs.
 * @param sections All career sections, used to skip attachments whose certification is archived.
 * @returns Existing detail IDs plus, for genuinely new entries in career order, every field and every non-archived achievement, link, and attached test or certificate.
 * @example detailsForNewEntries(section, selection, [entry.id], document.sections)
 */
export function detailsForNewEntries(
  section: CareerSection,
  selection: CareerResume["selection"][number],
  ids: string[],
  sections: CareerSection[] = [],
): Pick<
  CareerResume["selection"][number],
  "fieldIds" | "achievementIds" | "linkIds" | "evidenceIds"
> {
  const added = section.entries.filter(
    (entry) => ids.includes(entry.id) && !selection.entryIds.includes(entry.id),
  );
  const append = (existing: string[], next: string[]) => [
    ...existing,
    ...next.filter(
      (id, index) => !existing.includes(id) && next.indexOf(id) === index,
    ),
  ];
  return {
    fieldIds: append(
      selection.fieldIds,
      added.flatMap((entry) => entry.fields.map((field) => field.id)),
    ),
    achievementIds:
      section.kind === "languages"
        ? selection.achievementIds
        : append(
            selection.achievementIds,
            added.flatMap((entry) =>
              entry.achievements
                .filter((item) => !item.archived)
                .map((item) => item.id),
            ),
          ),
    linkIds:
      section.kind === "languages"
        ? selection.linkIds
        : append(
            selection.linkIds,
            added.flatMap((entry) =>
              entry.links
                .filter((item) => !item.archived)
                .map((item) => item.id),
            ),
          ),
    ...((section.kind === "languages" || selection.evidenceIds) && {
      evidenceIds: append(
        selection.evidenceIds ?? [],
        added.flatMap((entry) =>
          (entry.evidence ?? [])
            .filter(
              (item) =>
                !item.archived &&
                !certificationArchived({ sections }, item.entryId),
            )
            .map((item) => item.id),
        ),
      ),
    }),
  };
}

/** Copy committed configuration while retaining shared career identities.
 * @param source Committed source resume.
 * @param language Destination language; omission duplicates in the source language.
 * @returns {CareerResume} Fresh resume with independent configuration; cross-language overrides are cleared.
 * @example copyResume(resume, "pt-BR")
 */
export function copyResume(
  source: CareerResume,
  language = source.language,
): CareerResume {
  return {
    ...structuredClone(source),
    id: crypto.randomUUID(),
    language,
    name: `${source.name || "Untitled resume"} ${language === source.language ? "copy" : `(${language})`}`.slice(
      0,
      500,
    ),
    overrides:
      language === source.language ? structuredClone(source.overrides) : {},
    hanForms: language === source.language ? source.hanForms : "automatic",
  };
}

/** Resolve display wording, preserving explicit empty custom text and missing destination wording.
 * @param resume Resume whose single language is authoritative.
 * @param id Stable wording identity.
 * @param shared Career wording indexed by content language.
 * @returns {RichText} Custom text, destination career text, or empty text; never another language.
 * @example resolveResumeWording(resume, field.id, field.wording)
 */
export function resolveResumeWording(
  resume: CareerResume,
  id: string,
  shared: Record<string, RichText>,
): RichText {
  return Object.hasOwn(resume.overrides, id)
    ? resume.overrides[id]
    : (shared[resume.language] ?? "");
}

/** Read the optional date endpoint for current Experience entries in one resume.
 * @param resume Resume whose wording applies.
 * @returns The user's trimmed, NFC-normalized plain text, or an empty string when omitted.
 * @example currentRoleLabel(resume) // "Present"
 */
export function currentRoleLabel(resume: CareerResume): string {
  const value = resume.overrides[CURRENT_ROLE_WORDING];
  return typeof value === "string"
    ? value.replace(/\r\n?/g, "\n").normalize("NFC").trim()
    : "";
}

/** Resolve visibility without losing the stored hidden configuration or old schema-2 defaults.
 * @param document Committed career records.
 * @param resume Stored independent resume configuration.
 * @returns {CareerResume} Effective output selection with explicit contacts and summary visibility.
 * @example effectiveResume(document, resume).selection
 */
export function effectiveResume(
  document: Pick<CareerDocument, "profile"> &
    Partial<Pick<CareerDocument, "sections">>,
  resume: CareerResume,
): CareerResume {
  const languages = new Set(
    document.sections
      ?.filter((section) => section.kind === "languages")
      .map((section) => section.id),
  );
  return {
    ...resume,
    profileSelection: resume.profileSelection ?? [
      ...document.profile.fields
        .filter((field) => field.key !== "fullName")
        .map((field) => field.id),
      ...document.profile.links
        .filter((link) => !link.archived)
        .map((link) => link.id),
    ],
    summaryIncluded: resume.summaryIncluded ?? true,
    selection: resume.selection
      .filter((section) => !section.hidden)
      .map((section) => ({
        ...section,
        ...(languages.has(section.sectionId) &&
          !section.languageItemsExplicit && {
            achievementIds: [],
            linkIds: [],
          }),
        entryIds: section.entryIds.filter(
          (id) => !section.hiddenEntryIds?.includes(id),
        ),
      })),
  };
}

/** Update a single entry’s details or links while initializing explicit language selections section-wide.
 * @param selection Current section configuration.
 * @param kind Owning career section kind.
 * @param key The list being edited.
 * @param ownIds All choice identities belonging to the edited entry.
 * @param ids Explicit checked identities in their new order.
 * @returns Updated section config, with both dormant lists replaced on the first explicit inclusion.
 * @example updateEntryChoices(selection, "languages", "linkIds", ownIds, [link.id])
 */
export function updateEntryChoices(
  selection: CareerResume["selection"][number],
  kind: CareerSection["kind"],
  key: "fieldIds" | "achievementIds" | "linkIds" | "evidenceIds",
  ownIds: ReadonlySet<string>,
  ids: string[],
): CareerResume["selection"][number] {
  if (
    kind === "languages" &&
    !selection.languageItemsExplicit &&
    (key === "achievementIds" || key === "linkIds")
  ) {
    return ids.length
      ? {
          ...selection,
          languageItemsExplicit: true,
          achievementIds: [],
          linkIds: [],
          [key]: ids,
        }
      : selection;
  }
  const existing = selection[key] ?? [];
  const first = existing.findIndex((id) => ownIds.has(id));
  const next = existing.filter((id) => !ownIds.has(id));
  next.splice(first < 0 ? next.length : first, 0, ...ids);
  return { ...selection, [key]: next };
}

/** Remove an entry and its detail selections from a resume's section configuration.
 * @param selection Section configuration before removing the entry.
 * @param entryId Entry being removed, even if the shared record is unavailable.
 * @param entry Shared record whose field, achievement, link, and attachment IDs are removed.
 * @returns {CareerResume["selection"][number]} Section configuration with those attachment IDs removed.
 * @example removeEntryChoices(selection, entry.id, entry)
 */
export function removeEntryChoices(
  selection: CareerResume["selection"][number],
  entryId: string,
  entry: CareerEntry | undefined,
): CareerResume["selection"][number] {
  const ids = new Set(entry?.evidence?.map(({ id }) => id));
  const { hiddenEvidenceDetails, evidenceIds, ...rest } = selection;
  const retained = Object.entries(hiddenEvidenceDetails ?? {}).filter(
    ([id]) => !ids.has(id),
  );
  return {
    ...rest,
    entryIds: rest.entryIds.filter((id) => id !== entryId),
    ...(rest.hiddenEntryIds && {
      hiddenEntryIds: rest.hiddenEntryIds.filter((id) => id !== entryId),
    }),
    achievementIds: rest.achievementIds.filter(
      (id) => !entry?.achievements.some((item) => item.id === id),
    ),
    fieldIds: rest.fieldIds.filter(
      (id) => !entry?.fields.some((item) => item.id === id),
    ),
    linkIds: rest.linkIds.filter(
      (id) => !entry?.links.some((item) => item.id === id),
    ),
    ...(evidenceIds && {
      evidenceIds: evidenceIds.filter((id) => !ids.has(id)),
    }),
    ...(retained.length && {
      hiddenEvidenceDetails: Object.fromEntries(retained),
    }),
  };
}

/** List required headings in PDF order after applying the resume's visibility.
 * @param document Shared summary data.
 * @param effective Resume with hidden sections and entries removed.
 * @returns {string[]} Summary heading when prose shows, followed by headings of sections with visible entries.
 * @example requiredHeadingIds(document, effectiveResume(document, resume))
 */
export function requiredHeadingIds(
  document: Pick<CareerDocument, "summary">,
  effective: CareerResume,
): string[] {
  const prose = resolveResumeWording(
    effective,
    document.summary.id,
    document.summary.wording,
  );
  return [
    ...(effective.summaryIncluded && wordingText(prose).trim()
      ? [SUMMARY_HEADING]
      : []),
    ...effective.selection
      .filter(({ entryIds }) => entryIds.length > 0)
      .map(({ sectionId }) => sectionId),
  ];
}

/** Describe every customizable display value without exposing shared facts as editable wording.
 * @param document Shared career records.
 * @param language Resume content language.
 * @returns {ResumeWordingField[]} Stable identities, readable labels, inherited values and career navigation targets.
 * @example resumeWordingFields(document, "pt-BR")
 */
export function resumeWordingFields(
  document: CareerDocument,
  language: string,
): ResumeWordingField[] {
  const rows: ResumeWordingField[] = [];
  const add = ({
    prefix,
    wording,
    archived = false,
    rich = false,
    ...row
  }: Omit<ResumeWordingField, "label" | "shared" | "archived" | "rich"> & {
    prefix: string;
    wording: Record<string, RichText>;
    archived?: boolean;
    rich?: boolean;
  }) =>
    rows.push({
      ...row,
      label: prefix ? `${prefix} · ${row.shortLabel}` : row.shortLabel,
      shared: wording[language] ?? "",
      archived,
      rich,
    });
  const profile = {
    prefix: "Profile",
    destination: "profile",
    owner: "profile",
    groupId: "profile",
  } as const;
  for (const field of document.profile.fields.filter(
    (field) => field.type === "text",
  ))
    add({
      ...profile,
      id: field.id,
      shortLabel: careerFieldLabel(field.key),
      wording: field.wording,
    });
  document.profile.links.forEach((link, index) =>
    add({
      ...profile,
      id: link.id,
      shortLabel: `${link.name?.trim() || `Link ${index + 1}`} label`,
      wording: link.label,
      archived: link.archived,
    }),
  );
  add({
    id: SUMMARY_HEADING,
    prefix: "Summary",
    shortLabel: "Heading",
    wording: document.summary.heading ?? {},
    destination: "summary",
    owner: "summary",
    groupId: "summary",
  });
  add({
    id: document.summary.id,
    prefix: "",
    shortLabel: "Summary",
    wording: document.summary.wording,
    destination: "summary",
    owner: "summary",
    groupId: "summary",
    rich: true,
  });
  for (const section of document.sections) {
    const title = section.name || section.kind;
    const common = {
      owner: section.kind,
      icon: section.icon,
      groupId: section.id,
    };
    add({
      ...common,
      id: section.id,
      prefix: title,
      shortLabel: "Heading",
      wording: section.heading,
      destination: `section/${section.id}`,
      archived: section.archived,
    });
    for (const entry of section.entries) {
      const owner = {
        ...common,
        prefix: `${title} · ${entry.name || "Untitled entry"}`,
        destination: `entry/${entry.id}`,
        entryId: entry.id,
      };
      for (const field of entry.fields.filter((field) => field.type === "text"))
        add({
          ...owner,
          id: field.id,
          shortLabel: sectionFieldLabel(field.key, section.kind),
          wording: field.wording,
        });
      entry.achievements.forEach((item, index) =>
        add({
          ...owner,
          id: item.id,
          shortLabel:
            item.name?.trim() ||
            `${CAREER_TERMS[section.kind].detail} ${index + 1}`,
          wording: item.wording,
          archived: item.archived,
          rich: true,
        }),
      );
      entry.links.forEach((item, index) =>
        add({
          ...owner,
          id: item.id,
          shortLabel: `${item.name?.trim() || `Link ${index + 1}`} label`,
          wording: item.label,
          archived: item.archived,
        }),
      );
    }
  }
  return rows;
}

/** Collect every identity the resume's effective selection renders or orders.
 * @param document Shared career records.
 * @param resume Independent resume configuration.
 * @returns {Set<string>} Full name, selected contacts, summary, sections, entries, and their selected fields, achievements and links.
 * @example resumeSelectedIds(document, resume).has(entry.id)
 */
export function resumeSelectedIds(
  document: CareerDocument,
  resume: CareerResume,
): Set<string> {
  const effective = effectiveResume(document, resume);
  return new Set<string>([
    document.profile.fields.find((field) => field.key === "fullName")!.id,
    ...effective.profileSelection!,
    ...(effective.summaryIncluded ? [document.summary.id] : []),
    ...requiredHeadingIds(document, effective),
    ...effective.selection.flatMap((section) => [
      ...section.entryIds,
      ...section.entryIds.flatMap((id) => {
        const entry = document.sections
          .find((item) => item.id === section.sectionId)!
          .entries.find((item) => item.id === id)!;
        return [
          ...section.fieldIds,
          ...section.achievementIds,
          ...section.linkIds,
          ...(section.evidenceIds ?? []),
        ].filter((key) =>
          [
            ...entry.fields,
            ...entry.achievements,
            ...entry.links,
            ...(entry.evidence ?? []),
          ].some((item) => item.id === key),
        );
      }),
    ]),
  ]);
}

/** Group customizable wording by its Career details owner, in resume output order.
 * @param document Shared career records.
 * @param resume Independent resume whose language and selection apply.
 * @returns {ResumeWordingGroup[]} Required headings (each visible section's heading and, when the summary prose shows, its heading; these rows leave their own groups), then Profile, Summary, and sections (selected in resume order, then the rest); entries and rows list selected items in output order before excluded ones.
 * @example resumeWordingGroups(document, resume).filter((group) => group.included)
 */
export function resumeWordingGroups(
  document: CareerDocument,
  resume: CareerResume,
): ResumeWordingGroup[] {
  const effective = effectiveResume(document, resume);
  const selected = resumeSelectedIds(document, resume);
  // Certifications shown beneath a language render their own wording, so Wording
  // lists them as included even when the Certifications section is not selected.
  const certifications = new Map(
    document.sections
      .filter(({ kind }) => kind === "certifications")
      .flatMap(({ entries }) =>
        entries.map((record) => [record.id, record] as const),
      ),
  );
  for (const config of effective.selection)
    for (const evidenceId of config.evidenceIds ?? []) {
      const attachment = document.sections
        .find((section) => section.id === config.sectionId)
        ?.entries.filter((entry) => config.entryIds.includes(entry.id))
        .flatMap((entry) => entry.evidence ?? [])
        .find((item) => item.id === evidenceId);
      const record = attachment && certifications.get(attachment.entryId);
      if (!record) continue;
      const { name, fields, links } = resolveEvidenceDetails(
        record,
        config.hiddenEvidenceDetails?.[evidenceId],
      );
      selected.add(record.id);
      if (name) selected.add(name.id);
      for (const { id } of [...fields, ...links]) selected.add(id);
    }
  const byOrder = <T extends { id: string }>(items: T[], order: string[]) => {
    const rank = (id: string) => {
      const index = order.indexOf(id);
      return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    return [...items].sort((a, b) => rank(a.id) - rank(b.id));
  };
  const rows = resumeWordingFields(document, resume.language).map(
    (field): ResumeWordingRow => ({
      ...field,
      included: selected.has(field.id),
    }),
  );
  const required = requiredHeadingIds(document, effective);
  const groupRows = (groupId: string, entryId?: string) =>
    rows.filter(
      (row) =>
        row.groupId === groupId &&
        row.entryId === entryId &&
        !required.includes(row.id),
    );
  const groups: ResumeWordingGroup[] = [
    {
      id: "headings",
      owner: "resume",
      label: "Required headings",
      archived: false,
      included: required.length > 0,
      destination: "",
      rows: required.map((id) => {
        const row = rows.find((item) => item.id === id)!;
        return { ...row, shortLabel: row.label };
      }),
      entries: [],
    },
    {
      id: "profile",
      owner: "profile",
      label: "Profile",
      archived: false,
      included: true,
      destination: "profile",
      rows: byOrder(groupRows("profile"), [
        document.profile.fields.find((field) => field.key === "fullName")!.id,
        ...effective.profileSelection!,
      ]),
      entries: [],
    },
    {
      id: "summary",
      owner: "summary",
      label: "Summary",
      archived: false,
      included: !!effective.summaryIncluded,
      destination: "summary",
      rows: groupRows("summary"),
      entries: [],
    },
  ];
  const includesCurrentRole = document.sections.some(
    (section) =>
      section.kind === "experience" &&
      section.entries.some((entry) => entry.ongoing && selected.has(entry.id)),
  );
  if (
    includesCurrentRole ||
    Object.hasOwn(resume.overrides, CURRENT_ROLE_WORDING)
  ) {
    groups.splice(1, 0, {
      id: "experience-dates",
      owner: "resume",
      label: "Experience dates",
      included: true,
      archived: false,
      destination: "",
      rows: [
        {
          id: CURRENT_ROLE_WORDING,
          label: CURRENT_ROLE_LABEL,
          shortLabel: CURRENT_ROLE_LABEL,
          groupId: "experience-dates",
          owner: "resume",
          included: true,
          archived: false,
          rich: false,
          destination: "",
          shared: "",
        },
      ],
      entries: [],
    });
  }
  if (resume.layout.credentialDateCaptions === "on") {
    const defaults = credentialCaptions(resume.language);
    groups.splice(1, 0, {
      id: "credential-captions",
      owner: "resume",
      label: "Credential date labels",
      archived: false,
      included: true,
      destination: "",
      rows: CREDENTIAL_CAPTIONS.map((id, index) => {
        const label = index === 0 ? "Issue date label" : "Expiry date label";
        return {
          id,
          label,
          shortLabel: label,
          groupId: "credential-captions",
          owner: "resume",
          included: true,
          archived: false,
          rich: false,
          destination: "",
          shared: defaults[id],
        };
      }),
      entries: [],
    });
  }
  const sections = byOrder(
    document.sections,
    effective.selection.map((item) => item.sectionId),
  );
  for (const section of sections) {
    const config = effective.selection.find(
      (item) => item.sectionId === section.id,
    );
    const detailOrder = config
      ? [...config.fieldIds, ...config.achievementIds, ...config.linkIds]
      : [];
    groups.push({
      id: section.id,
      owner: section.kind,
      icon: section.icon,
      label: section.name || section.kind,
      archived: section.archived,
      included:
        selected.has(section.id) ||
        section.entries.some(({ id }) => selected.has(id)),
      destination: `list/${section.id}`,
      rows: groupRows(section.id),
      entries: byOrder(section.entries, config?.entryIds ?? []).map((entry) => {
        const entryRows = groupRows(section.id, entry.id);
        return {
          id: entry.id,
          label: entry.name || "Untitled entry",
          archived: entry.archived,
          included: selected.has(entry.id),
          destination: `entry/${entry.id}`,
          rows: [entry.fields, entry.achievements, entry.links].flatMap(
            (items) =>
              byOrder(
                entryRows.filter((row) =>
                  items.some((item) => item.id === row.id),
                ),
                detailOrder,
              ),
          ),
        };
      }),
    });
  }
  return groups;
}

export type ProfileContact = { id: string } & (
  | { kind: "email" | "phone" | "location"; text: string }
  | { kind: "link"; text: string; url: string; icon?: CareerLink["icon"] }
);

/** Resolve nonempty profile contacts in output order, optionally combining city and country.
 * @param document Committed shared career records.
 * @param resume Independent resume with selections and wording overrides.
 * @param contactLocation Location grouping; missing values keep city and country separate.
 * @returns {ProfileContact[]} Displayed contact items; a combined location sits at the first selected city/country position and joins their values in selection order.
 * @example profileContacts(document, resume, "combined")
 */
export function profileContacts(
  document: Pick<CareerDocument, "profile">,
  resume: CareerResume,
  contactLocation: CareerResume["layout"]["contactLocation"] = resume.layout
    .contactLocation,
): ProfileContact[] {
  const selected = effectiveResume(document, resume).profileSelection!;
  const fields = document.profile.fields;
  const value = (id: string) => {
    const field = fields.find((item) => item.id === id);
    if (!field) return "";
    return field.type === "text"
      ? wordingText(resolveResumeWording(resume, id, field.wording))
      : field.fact;
  };
  const locationIds = selected.filter((id) =>
    fields.some(
      (field) =>
        field.id === id && (field.key === "city" || field.key === "country"),
    ),
  );
  const items: ProfileContact[] = [];
  const destinations = new Set<string>();
  for (const id of selected) {
    const field = fields.find((item) => item.id === id);
    if (field) {
      const location = locationIds.includes(id);
      if (location && contactLocation === "combined") {
        if (id !== locationIds[0]) continue;
        const text = locationIds
          .map(value)
          .filter((part) => !!part.trim())
          .join(", ");
        if (text) items.push({ id, kind: "location", text });
        continue;
      }
      const text = value(id);
      if (!text.trim()) continue;
      items.push({
        id,
        kind:
          field.key === "email"
            ? "email"
            : field.key === "phone"
              ? "phone"
              : "location",
        text,
      });
      continue;
    }
    const link = document.profile.links.find((item) => item.id === id);
    if (link?.url) {
      const destination = destinationKey(link.url);
      if (destinations.has(destination)) continue;
      destinations.add(destination);
      items.push({
        id,
        kind: "link",
        text: wordingText(resolveResumeWording(resume, id, link.label)),
        url: link.url,
        icon: link.icon,
      });
    }
  }
  return items;
}

/** Describe nonempty committed contacts in the same order as output, for layout row controls.
 * @param document Committed shared career records.
 * @param resume Independent resume with selections and wording overrides.
 * @param contactLocation Draft location grouping, so row controls match the edited layout.
 * @returns {string[]} Effective displayed contact values, omitting empty items without cross-language fallback.
 * @example profileContactLabels(document, resume, draft.contactLocation)
 */
export function profileContactLabels(
  document: CareerDocument,
  resume: CareerResume,
  contactLocation?: CareerResume["layout"]["contactLocation"],
): string[] {
  return profileContacts(document, resume, contactLocation).map((item) =>
    item.kind === "link" ? item.text || item.url : item.text,
  );
}
