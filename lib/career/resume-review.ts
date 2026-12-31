import { reviewSelection, shareSelection } from "@/lib/career/content-review";
import { resolveEvidenceDetails } from "@/lib/career/evidence-details";
import { resolveResumeOutput } from "@/lib/career/render-input";
import {
  effectiveResume,
  resolveResumeWording,
  resumeSelectedIds,
  resumeWordingGroups,
} from "@/lib/career/resumes";
import { reviewLayout } from "@/lib/career/review-layout";
import { reviewStyles, styleContent } from "@/lib/career/review-styles";
import {
  reviewLayoutReference,
  reviewTemplate,
} from "@/lib/career/review-template";
import { CAREER_TERMS, sectionFieldLabel } from "@/lib/career/terminology";
import type { RichText } from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerEntry,
  CareerField,
  CareerLink,
  CareerResume,
  CareerSection,
  ResumeOutputIssue,
} from "@/types-and-constants/career";
import {
  CURRENT_ROLE_LABEL,
  CURRENT_ROLE_WORDING,
  SUMMARY_HEADING,
} from "@/types-and-constants/career";
import type {
  ResumeReviewExport,
  ResumeReviewIssue,
  ReviewAdditionalEntry,
  ReviewArea,
  ReviewEntry,
  ReviewEvidence,
  ReviewField,
  ReviewLayout,
  ReviewLink,
  ReviewSection,
  ReviewSelection,
  ReviewStyles,
  ReviewTemplate,
  ReviewWording,
} from "@/types-and-constants/resume-review";

type Selection = CareerResume["selection"][number];

type ReviewBase = Pick<
  ResumeReviewExport,
  "profile" | "summary" | "content"
> & {
  layout: ReviewLayout;
  template: ReviewTemplate;
  styles: ReviewStyles;
  /** All selection evidence; exports filter it to the disclosed records. */
  selection: ReviewSelection;
  resume: Omit<ResumeReviewExport["resume"], "revision">;
  choices: ReviewAdditionalEntry[];
  issues: ResumeOutputIssue[];
  /** Rendered layout changes, once the browser finished them. */
  layoutTests?: ResumeReviewExport["layoutTests"];
};

type RecordReference = { sectionId: string; entryId?: string };

/** Index committed sections and entries by their actual ownership.
 * @param document Latest observed saved content.
 * @returns {Map<string, Set<string>>} Section IDs mapped to the entry IDs each still owns.
 * @example reviewRecords(head.document).get("projects")
 */
export function reviewRecords(document: CareerDocument) {
  return new Map(
    document.sections.map(({ id, entries }) => [
      id,
      new Set(entries.map((entry) => entry.id)),
    ]),
  );
}

/** Read the identities a section, entry, or attachment contributes to a review.
 * @param sectionId Owning Career details section.
 * @param entries Included entries or the optional entry being assessed.
 * @returns {RecordReference[]} Section, entry and attached certification references.
 * @example entryReferences("experience", review.content[0].entries)
 */
function entryReferences(
  sectionId: string,
  entries: ReviewEntry[],
): RecordReference[] {
  return [
    { sectionId },
    ...entries.flatMap(({ entryId, evidence }) => [
      { sectionId, entryId },
      ...(evidence ?? []).map(({ sectionId, entryId }) => ({
        sectionId,
        entryId,
      })),
    ]),
  ];
}

/** Check whether every referenced Career details record still exists.
 * @param records Latest observed section and entry index.
 * @param references Pinned identities, including optional records the customer selected.
 * @returns {boolean} True when all records remain in their owning sections.
 * @example reviewRecordsExist(records, reviewReferences(review, selected))
 */
export function reviewRecordsExist(
  records: ReturnType<typeof reviewRecords>,
  references: readonly RecordReference[],
) {
  return references.every(({ sectionId, entryId }) => {
    const entries = records.get(sectionId);
    return entries && (entryId === undefined || entries.has(entryId));
  });
}

/** Collect the records whose permanent deletion invalidates the complete review.
 * @param base Pinned sharing projection.
 * @param selected IDs explicitly selected in Additional Career details.
 * @returns {RecordReference[]} Included references and any selected optional references.
 * @example reviewReferences(base, new Set(["release_dashboard"]))
 */
export function reviewReferences(
  base: ReviewBase,
  selected: ReadonlySet<string>,
) {
  return [
    ...base.content.flatMap(({ sectionId, entries }) =>
      entryReferences(sectionId, entries),
    ),
    ...base.choices
      .filter(({ entryId }) => selected.has(entryId))
      .flatMap((entry) => entryReferences(entry.sectionId, [entry])),
  ];
}

/** Collect the records one finished export contains.
 * @param review Export whose content and additional details are shared.
 * @returns {RecordReference[]} Every section, entry, and attached certification in the JSON.
 * @example exportedReferences(JSON.parse(reviewText))
 */
export function exportedReferences(
  review: Pick<ResumeReviewExport, "content" | "additionalCareerDetails">,
): RecordReference[] {
  return [
    ...review.content.flatMap(({ sectionId, entries }) =>
      entryReferences(sectionId, entries),
    ),
    ...review.additionalCareerDetails.flatMap((entry) =>
      entryReferences(entry.sectionId, [entry]),
    ),
  ];
}

/** Name one record for comparison across saved documents.
 * @param reference Section, or an entry in its owning section.
 * @returns {string} `section` or `section/entry`; IDs never contain a slash.
 * @example recordKey({ sectionId: "projects", entryId: "dashboard" }) // "projects/dashboard"
 */
export function recordKey({ sectionId, entryId }: RecordReference): string {
  return entryId === undefined ? sectionId : `${sectionId}/${entryId}`;
}

/** Find sections and entries that one commit permanently removes.
 * @param before Saved document.
 * @param after Document being committed.
 * @returns {string[]} Record keys present before and absent after; archiving removes nothing.
 * @example removedRecords(head.document, next.document)
 */
export function removedRecords(
  before: CareerDocument,
  after: CareerDocument,
): string[] {
  const keys = (document: CareerDocument) =>
    document.sections.flatMap(({ id: sectionId, entries }) => [
      recordKey({ sectionId }),
      ...entries.map(({ id: entryId }) => recordKey({ sectionId, entryId })),
    ]);
  const kept = new Set(keys(after));
  return keys(before).filter((key) => !kept.has(key));
}

/** Filter the pinned picker against the latest observed committed identities.
 * @param base Pinned sharing projection.
 * @param records Latest observed section and entry index.
 * @returns {ReviewAdditionalEntry[]} Pinned optional entries that are still available.
 * @example availableReviewEntries(base, reviewRecords(current.document))
 */
export function availableReviewEntries(
  base: ReviewBase,
  records: ReturnType<typeof reviewRecords>,
) {
  return base.choices.filter((entry) =>
    reviewRecordsExist(records, entryReferences(entry.sectionId, [entry])),
  );
}

/** Select saved item IDs in resume order or use the active shared order.
 * @param items Shared records in Career details order.
 * @param ids Resume selection in saved order, or undefined for active shared records.
 * @returns {T[]} The matching items in the requested order.
 * @example orderedItems(entry.links, selection.linkIds)
 */
function orderedItems<T extends { id: string; archived?: boolean }>(
  items: readonly T[],
  ids?: readonly string[],
): T[] {
  if (!ids) return items.filter(({ archived }) => !archived);
  const byId = new Map(items.map((item) => [item.id, item]));
  return ids.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
}

/** Resolve the allowlisted export model exclusively from the reviewed document.
 * @param document Immutable committed career content.
 * @param resumeId Reviewed resume identity.
 * @param revision Reviewed committed revision.
 * @returns {ReviewBase | null} Sharing content, optional records and internal issue targets, or null if the resume is missing.
 * @example prepareResumeReview(head.document, resumeId, head.revision)
 */
export function prepareResumeReview(
  document: CareerDocument,
  resumeId: string,
  revision: number,
): ReviewBase | null {
  const stored = document.resumes.find(({ id }) => id === resumeId);
  if (!stored) return null;
  const resume = effectiveResume(document, stored);
  const output = resolveResumeOutput(document, resumeId, revision);
  const groups = resumeWordingGroups(document, stored);
  const labels = new Map(
    groups.flatMap(({ rows, entries }) =>
      [...rows, ...entries.flatMap((entry) => entry.rows)].map(
        ({ id, shortLabel }) => [id, shortLabel] as const,
      ),
    ),
  );
  const headings = new Map(
    output.headings.map(({ fieldId, text }) => [fieldId, text]),
  );
  const sections = new Map(
    document.sections.map((section) => [section.id, section]),
  );
  const selected = resumeSelectedIds(document, stored);
  const certifications = new Map(
    document.sections
      .filter(({ kind }) => kind === "certifications")
      .flatMap((section) =>
        section.entries.map((entry) => [entry.id, { section, entry }] as const),
      ),
  );

  /** Capture exact wording in the reviewed language, including empty overrides.
   * @param id Editable wording identity.
   * @param label Fallback editor label.
   * @param values Shared wording by language.
   * @param sharedOnly Whether this item comes from optional Career details.
   * @returns {ReviewWording} Shared text and reviewed wording when included in the resume.
   * @example wording(field.id, "Title", field.wording, false)
   */
  function wording(
    id: string,
    label: string,
    values: Record<string, RichText>,
    sharedOnly: boolean,
  ): ReviewWording {
    return {
      id,
      label: labels.get(id) ?? label,
      shared: values[resume.language] ?? "",
      ...(!sharedOnly && {
        ...(Object.hasOwn(resume.overrides, id) && {
          override: resume.overrides[id],
        }),
        effective: resolveResumeWording(resume, id, values),
      }),
    };
  }

  /** Project a selected field or an active shared field.
   * @param value Shared field owned by the entry or profile.
   * @param kind Owning section kind, if any.
   * @param sharedOnly Whether to omit resume-specific wording.
   * @returns {ReviewField} Typed field fact or localized wording.
   * @example field(project.fields[0], "projects", true)
   */
  function field(
    value: CareerField,
    kind: CareerSection["kind"] | undefined,
    sharedOnly: boolean,
  ): ReviewField {
    const label = sectionFieldLabel(value.key, kind);
    return value.type === "text"
      ? wording(value.id, label, value.wording, sharedOnly)
      : { id: value.id, label, fact: value.fact };
  }

  /** Project the display wording and destination of a link.
   * @param value Saved link.
   * @param sharedOnly Whether to omit resume-specific wording.
   * @returns {ReviewLink} Editable label with its exact destination.
   * @example link(entry.links[0], false)
   */
  function link(value: CareerLink, sharedOnly: boolean): ReviewLink {
    return {
      ...wording(value.id, "Link label", value.label, sharedOnly),
      url: value.url,
    };
  }

  /** Project one selected or optional Career details entry.
   * @param section Section owning the entry.
   * @param entry Entry supplying selected content.
   * @param selection Resume selection, or undefined for active shared fields and details.
   * @returns {ReviewEntry} Ordered content and any selected attachment details.
   * @example projectEntry(projects, entry, selection)
   */
  function projectEntry(
    section: CareerSection,
    entry: CareerEntry,
    selection?: Selection,
  ): ReviewEntry {
    const sharedOnly = !selection;
    const ongoing = section.kind === "experience" && entry.ongoing;
    const attachments = orderedItems(
      entry.evidence ?? [],
      selection ? (selection.evidenceIds ?? []) : undefined,
    );
    const evidence = attachments.flatMap((attachment): ReviewEvidence[] => {
      const certification = certifications.get(attachment.entryId);
      if (
        !certification ||
        (sharedOnly &&
          (certification.section.archived || certification.entry.archived))
      )
        return [];
      const { name, fields, links } = resolveEvidenceDetails(
        certification.entry,
        selection?.hiddenEvidenceDetails?.[attachment.id],
      );
      return [
        {
          attachmentId: attachment.id,
          sectionId: certification.section.id,
          sectionLabel: certification.section.name,
          entryId: certification.entry.id,
          label: certification.entry.name || "Untitled entry",
          fields: [...(name ? [name] : []), ...fields].map((value) =>
            field(value, "certifications", sharedOnly),
          ),
          links: links.map((value) => link(value, sharedOnly)),
        },
      ];
    });
    return {
      entryId: entry.id,
      label: entry.name || "Untitled entry",
      ...(ongoing && { ongoing }),
      fields: orderedItems(entry.fields, selection?.fieldIds).flatMap(
        (value): ReviewField[] => {
          if (!ongoing || value.key !== "end")
            return [field(value, section.kind, sharedOnly)];
          return sharedOnly
            ? []
            : [
                {
                  ...wording(
                    CURRENT_ROLE_WORDING,
                    CURRENT_ROLE_LABEL,
                    {},
                    false,
                  ),
                  selectionId: value.id,
                },
              ];
        },
      ),
      achievements: orderedItems(
        entry.achievements,
        selection?.achievementIds,
      ).map((item) =>
        wording(
          item.id,
          CAREER_TERMS[section.kind].detail,
          item.wording,
          sharedOnly,
        ),
      ),
      links: orderedItems(entry.links, selection?.linkIds).map((value) =>
        link(value, sharedOnly),
      ),
      ...(evidence.length > 0 && { evidence }),
    };
  }

  const content = resume.selection.flatMap((selection): ReviewSection[] => {
    const section = sections.get(selection.sectionId);
    if (!section || !headings.has(section.id)) return [];
    return [
      {
        sectionId: section.id,
        kind: section.kind,
        label: section.name,
        heading: {
          ...wording(section.id, "Heading", section.heading, false),
          printed: headings.get(section.id)!,
        },
        entries: orderedItems(section.entries, selection.entryIds).map((item) =>
          projectEntry(section, item, selection),
        ),
      },
    ];
  });
  for (const { entries } of content)
    for (const entry of entries)
      for (const attachment of entry.evidence ?? [])
        selected.add(attachment.entryId);

  const choices = document.sections
    .filter(({ archived }) => !archived)
    .flatMap((section) =>
      section.entries
        .filter(({ archived, id }) => !archived && !selected.has(id))
        .map((entry): ReviewAdditionalEntry => ({
          sectionId: section.id,
          sectionLabel: section.name,
          ...projectEntry(section, entry),
          includedInResume: false,
        })),
    );
  const fullName = document.profile.fields.find(
    ({ key }) => key === "fullName",
  );
  const profileIds = [
    ...(fullName ? [fullName.id] : []),
    ...(resume.profileSelection ?? []),
  ];
  return {
    resume: {
      id: resume.id,
      name: resume.name,
      language: resume.language,
      template: resume.template,
    },
    profile: {
      fields: orderedItems(document.profile.fields, profileIds).map((value) =>
        field(value, undefined, false),
      ),
      links: orderedItems(document.profile.links, profileIds).map((value) =>
        link(value, false),
      ),
    },
    ...(resume.summaryIncluded && {
      summary: {
        heading: {
          ...wording(
            SUMMARY_HEADING,
            "Heading",
            document.summary.heading ?? {},
            false,
          ),
          printed: headings.get(SUMMARY_HEADING) ?? "",
        },
        wording: wording(
          document.summary.id,
          "Summary",
          document.summary.wording,
          false,
        ),
      },
    }),
    content,
    selection: reviewSelection(document, stored),
    choices,
    issues: output.issues,
    layout: reviewLayout(resume.layout, content),
    template: reviewTemplate(resume),
    styles: reviewStyles(
      resume.layout,
      styleContent(document, resume, headings),
    ),
  };
}

/** List the Content & order identities one exported entry discloses.
 * @param entry Included or explicitly shared entry.
 * @returns {string[]} Entry, detail, and attachment IDs with each attached certification's exported records.
 * @example disclosedIds(review.content[0].entries[0])
 */
function disclosedIds(entry: ReviewEntry): string[] {
  const fieldIds = (fields: ReviewField[]) =>
    fields.map((value) =>
      "selectionId" in value && value.selectionId
        ? value.selectionId
        : value.id,
    );
  return [
    entry.entryId,
    ...fieldIds(entry.fields),
    ...[...entry.achievements, ...entry.links].map(({ id }) => id),
    ...(entry.evidence ?? []).flatMap((item) => [
      item.attachmentId,
      item.sectionId,
      item.entryId,
      ...fieldIds(item.fields),
      ...item.links.map(({ id }) => id),
    ]),
  ];
}

/** Keep the identity of an entry and its certifications without their text.
 * @param entry Entry printed in the PDF.
 * @returns {ReviewEntry} IDs and names, so deleting a printed record still ends the review.
 * @example entryIdentity(review.content[0].entries[0])
 */
function entryIdentity({
  entryId,
  label,
  ongoing,
  evidence,
}: ReviewEntry): ReviewEntry {
  return {
    entryId,
    label,
    ...(ongoing && { ongoing }),
    fields: [],
    achievements: [],
    links: [],
    ...(evidence && {
      evidence: evidence.map((item) => ({ ...item, fields: [], links: [] })),
    }),
  };
}

/** Whether a review needs the resume's text, rather than only its Layout.
 * @param areas Areas under review.
 * @returns {boolean} False for a layout-only review.
 * @example reviewsText(["Layout"]) // false
 */
export function reviewsText(areas: readonly ReviewArea[]): boolean {
  return areas.some((area) => area !== "Layout");
}

const issueLabels: Record<ResumeOutputIssue["code"], string> = {
  "missing-resume": "Resume unavailable",
  "unverified-language": "PDF output is unavailable for this content language",
  "missing-wording": "Required wording is missing",
  "missing-heading": "A required heading is missing",
  "unsupported-text": "The PDF renderer does not support some text",
  "invalid-link": "A link destination is invalid",
  "invalid-draft": "PDF content could not be validated",
};

/** Assemble the versioned export, filtering privacy-sensitive fields and diagnostics.
 * @param base Pinned content and issue targets.
 * @param revision Reviewed committed revision.
 * @param id Neutral review identifier shared by both filenames.
 * @param selected Explicitly selected optional entry IDs.
 * @param profileIncluded Whether selected profile content may be included.
 * @param pdfAvailable Whether this session prepared verified saved PDF bytes.
 * @param selectionContextId Identifier issued for these exact shared records and profile choice.
 * @param areas Areas under review, in listed order. A layout-only review leaves out resume text, profile content, and optional entries.
 * @returns {ResumeReviewExport} JSON-safe allowlisted projection for one saved resume.
 * @example exportResumeReview(base, 42, "v2-a7k3", selected, false, true, contextId, ["Wording"])
 */
export function exportResumeReview(
  base: ReviewBase,
  revision: number,
  id: string,
  selected: ReadonlySet<string>,
  profileIncluded: boolean,
  pdfAvailable: boolean,
  selectionContextId: string,
  areas: readonly ReviewArea[],
): ResumeReviewExport {
  const text = reviewsText(areas);
  const profile = profileIncluded && text ? base.profile : undefined;
  const summary = text ? base.summary : undefined;
  const content = text
    ? base.content
    : base.content.map((section) => ({
        ...section,
        entries: section.entries.map(entryIdentity),
      }));
  const fields = new Map<string, string>();
  for (const value of [...(profile?.fields ?? []), ...(profile?.links ?? [])])
    fields.set(value.id, value.label);
  if (summary) {
    fields.set(summary.heading.id, "Summary heading");
    fields.set(summary.wording.id, "Summary");
  }
  for (const section of content) {
    fields.set(section.heading.id, `${section.label} heading`);
    for (const entry of section.entries) {
      for (const value of [
        ...entry.fields,
        ...entry.achievements,
        ...entry.links,
      ])
        fields.set(value.id, `${entry.label} · ${value.label}`);
      for (const evidence of entry.evidence ?? [])
        for (const value of [...evidence.fields, ...evidence.links])
          fields.set(value.id, `${evidence.label} · ${value.label}`);
    }
  }
  const readinessIssues = base.issues.map(
    ({ code, recordId, target }): ResumeReviewIssue => {
      const label = fields.get(recordId);
      return {
        code,
        label: label ?? issueLabels[code],
        ...(label && {
          fieldId: recordId,
          area: target?.destination.startsWith("resume-wording/")
            ? "Wording"
            : "Career details",
        }),
      };
    },
  );
  const additional = text
    ? base.choices.filter(({ entryId }) => selected.has(entryId))
    : [];
  const disclosed = new Set([
    ...[...(profile?.fields ?? []), ...(profile?.links ?? [])].map(
      ({ id }) => id,
    ),
    ...(summary ? [summary.wording.id] : []),
    ...content.flatMap(({ sectionId, entries }) => [
      sectionId,
      ...entries.flatMap(disclosedIds),
    ]),
    ...additional.flatMap((entry) => [entry.sectionId, ...disclosedIds(entry)]),
  ]);
  return {
    format: "verso.resume-review",
    schemaVersion: 1,
    resume: { ...base.resume, revision },
    review: {
      id,
      selectionContextId,
      pdfAvailable,
      profileIncluded: Boolean(profile),
      areas: [...areas],
    },
    ...(profile && { profile }),
    ...(summary && { summary }),
    content,
    selection: areas.includes("Content & order")
      ? shareSelection(base.selection, disclosed, profileIncluded)
      : { states: [], orders: [] },
    additionalCareerDetails: additional,
    ...(areas.includes("Layout") && {
      layout: base.layout,
      template: base.template,
      styles: base.styles,
      layoutReference: reviewLayoutReference,
      ...(base.layoutTests && { layoutTests: base.layoutTests }),
    }),
    readinessIssues,
  };
}
