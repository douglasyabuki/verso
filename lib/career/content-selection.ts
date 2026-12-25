import { setEvidenceDetail } from "@/lib/career/evidence-details";
import { certificationArchived } from "@/lib/career/model";
import {
  detailsForNewEntries,
  effectiveResume,
  resolveResumeWording,
  type ResumeContent,
  updateEntryChoices,
} from "@/lib/career/resumes";
import {
  CAREER_TERMS,
  EVIDENCE_TERMS,
  linkRowLabel,
  sectionFieldLabel,
} from "@/lib/career/terminology";
import { type RichText, wordingText } from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerLink,
  CareerResume,
  CareerSection,
  EvidenceDetailKey,
} from "@/types-and-constants/career";
import {
  CURRENT_ROLE_LABEL,
  CURRENT_ROLE_WORDING,
} from "@/types-and-constants/career";
import type { ReviewSelectionList } from "@/types-and-constants/resume-review";

type Selection = CareerResume["selection"][number];

const choiceKeys = {
  fields: "fieldIds",
  achievements: "achievementIds",
  links: "linkIds",
  attachments: "evidenceIds",
} as const;

export type ContentNode = {
  id: string;
  /** Sortable list that owns the record; the summary is a standalone choice. */
  list?: ReviewSelectionList;
  label: string;
  value: string;
  archived: boolean;
  /** Certification described by an attachment. */
  certificationId?: string;
};

/** Update one configured section, creating it as excluded when it is absent.
 * @param content Saved or draft resume selection.
 * @param sectionId Section being changed.
 * @param update Pure change to the section configuration.
 * @returns {ResumeContent} Selection with only that section changed.
 * @example changeSection(content, "projects", (value) => ({ ...value, hidden: false }))
 */
function changeSection(
  content: ResumeContent,
  sectionId: string,
  update: (value: Selection) => Selection,
): ResumeContent {
  const current = content.selection.find(
    (section) => section.sectionId === sectionId,
  );
  const changed = update(
    current ?? {
      sectionId,
      entryIds: [],
      fieldIds: [],
      achievementIds: [],
      linkIds: [],
      hidden: true,
    },
  );
  return {
    ...content,
    selection: current
      ? content.selection.map((section) =>
          section === current ? changed : section,
        )
      : [...content.selection, changed],
  };
}

/** Find the identities one entry owns in a detail list.
 * @param section Shared section, if it exists.
 * @param list Detail list naming the entry.
 * @returns {Set<string>} All owned identities, including archived records.
 * @example ownedIds(projects, { list: "links", sectionId: "projects", entryId: "dashboard" })
 */
function ownedIds(
  section: CareerSection | undefined,
  list: ReviewSelectionList,
) {
  const entry = section?.entries.find(({ id }) => id === list.entryId);
  const items =
    list.list === "fields"
      ? entry?.fields
      : list.list === "achievements"
        ? entry?.achievements
        : list.list === "links"
          ? entry?.links
          : entry?.evidence;
  return new Set(items?.map(({ id }) => id));
}

/** Read a sortable list as Content & order shows it, keeping choices inside excluded owners.
 * @param document Shared career records.
 * @param content Saved or draft resume selection.
 * @param list List to read.
 * @returns {string[]} Selected identities in resume order.
 * @example contentListIds(document, resume, { list: "entries", sectionId: "projects" })
 */
export function contentListIds(
  document: CareerDocument,
  content: ResumeContent,
  list: ReviewSelectionList,
): string[] {
  if (list.list === "contacts")
    return effectiveResume(document, content).profileSelection!;
  if (list.list === "sections")
    return content.selection
      .filter(({ hidden }) => !hidden)
      .map(({ sectionId }) => sectionId);
  const config = content.selection.find(
    ({ sectionId }) => sectionId === list.sectionId,
  );
  if (!config) return [];
  if (list.list === "entries")
    return config.entryIds.filter((id) => !config.hiddenEntryIds?.includes(id));
  const section = document.sections.find(({ id }) => id === list.sectionId);
  if (
    section?.kind === "languages" &&
    !config.languageItemsExplicit &&
    (list.list === "achievements" || list.list === "links")
  )
    return [];
  const own = ownedIds(section, list);
  return (config[choiceKeys[list.list]] ?? []).filter((id) => own.has(id));
}

/** Apply a new selection and order to one Content & order list.
 * @param document Shared career records supplying first-inclusion defaults.
 * @param content Saved or draft resume selection.
 * @param list List being changed.
 * @param ids Selected identities in their new order.
 * @returns {ResumeContent} Updated selection, retaining choices hidden by an exclusion.
 * @example changeContentList(document, resume, { list: "sections" }, ["projects"])
 */
export function changeContentList(
  document: CareerDocument,
  content: ResumeContent,
  list: ReviewSelectionList,
  ids: string[],
): ResumeContent {
  if (list.list === "contacts") return { ...content, profileSelection: ids };
  if (list.list === "sections") {
    const order = [
      ...ids,
      ...content.selection
        .map(({ sectionId }) => sectionId)
        .filter((id) => !ids.includes(id)),
    ];
    return {
      ...content,
      selection: order.map((sectionId) => ({
        ...(content.selection.find((item) => item.sectionId === sectionId) ?? {
          sectionId,
          entryIds: [],
          achievementIds: [],
          fieldIds: [],
          linkIds: [],
        }),
        hidden: !ids.includes(sectionId),
      })),
    };
  }
  const section = document.sections.find(({ id }) => id === list.sectionId);
  if (!section) return content;
  const { list: kind } = list;
  if (kind === "entries")
    return changeSection(content, section.id, (current) => {
      const entryIds = [
        ...ids,
        ...current.entryIds.filter((id) => !ids.includes(id)),
      ];
      return {
        ...current,
        ...detailsForNewEntries(section, current, ids, document.sections),
        entryIds,
        hiddenEntryIds: entryIds.filter((id) => !ids.includes(id)),
      };
    });
  return changeSection(content, section.id, (current) =>
    updateEntryChoices(
      current,
      section.kind,
      choiceKeys[kind],
      ownedIds(section, list),
      ids,
    ),
  );
}

/** Include or omit one printed detail of an attached test or certificate.
 * @param content Saved or draft resume selection.
 * @param sectionId Languages section owning the attachment.
 * @param attachmentId Attachment identity.
 * @param key Detail controlled by the checkbox.
 * @param included Whether the detail should print.
 * @returns {ResumeContent} Updated selection.
 * @example changeEvidenceDetail(content, "languages", "toefl", "score", false)
 */
export function changeEvidenceDetail(
  content: ResumeContent,
  sectionId: string,
  attachmentId: string,
  key: EvidenceDetailKey,
  included: boolean,
): ResumeContent {
  return changeSection(content, sectionId, (current) =>
    setEvidenceDetail(current, attachmentId, key, included),
  );
}

/** Enumerate the sortable lists offered by Content & order.
 * @param document Shared career records.
 * @returns {ReviewSelectionList[]} Contacts, sections, then every entry and detail list in career order.
 * @example contentLists(document).filter(({ list }) => list === "entries")
 */
export function contentLists(document: CareerDocument): ReviewSelectionList[] {
  return [
    { list: "contacts" },
    { list: "sections" },
    ...document.sections.flatMap(
      ({ id: sectionId, kind, entries }): ReviewSelectionList[] => [
        { list: "entries", sectionId },
        ...entries.flatMap(({ id: entryId }): ReviewSelectionList[] => [
          { list: "fields", sectionId, entryId },
          ...(kind === "languages"
            ? [{ list: "attachments" as const, sectionId, entryId }]
            : []),
          { list: "achievements", sectionId, entryId },
          { list: "links", sectionId, entryId },
        ]),
      ],
    ),
  ];
}

/** Index every record that Content & order can include, exclude, or move.
 * @param document Shared career records.
 * @param resume Resume whose language and wording label the records.
 * @returns {Map<string, ContentNode>} Records by globally unique identity, in career order.
 * @example contentNodes(document, resume).get("projects")?.label
 */
export function contentNodes(
  document: CareerDocument,
  resume: CareerResume,
): Map<string, ContentNode> {
  const nodes = new Map<string, ContentNode>();
  const text = (id: string, shared: Record<string, RichText>) =>
    wordingText(resolveResumeWording(resume, id, shared));
  const add = (node: ContentNode) => nodes.set(node.id, node);
  const addLinks = (links: CareerLink[], list: ReviewSelectionList) =>
    links.forEach((link, index) => {
      const row = linkRowLabel(link, index, text(link.id, link.label));
      add({
        id: link.id,
        list,
        label: row.title,
        value: link.url,
        archived: link.archived,
      });
    });
  add({
    id: document.summary.id,
    label: "Summary",
    value: text(document.summary.id, document.summary.wording),
    archived: false,
  });
  for (const field of document.profile.fields)
    if (field.key !== "fullName")
      add({
        id: field.id,
        list: { list: "contacts" },
        label: sectionFieldLabel(field.key),
        value:
          field.type === "text" ? text(field.id, field.wording) : field.fact,
        archived: false,
      });
  addLinks(document.profile.links, { list: "contacts" });
  const records = new Map(
    document.sections.flatMap(({ entries }) =>
      entries.map((entry) => [entry.id, entry] as const),
    ),
  );
  for (const section of document.sections) {
    const sectionId = section.id;
    add({
      id: sectionId,
      list: { list: "sections" },
      label: section.name || section.kind,
      value: "",
      archived: section.archived,
    });
    for (const entry of section.entries) {
      const owner = { sectionId, entryId: entry.id };
      const title = entry.fields.find(({ key }) =>
        ["title", "degree"].includes(key),
      );
      add({
        id: entry.id,
        list: { list: "entries", sectionId },
        label:
          entry.name ||
          wordingText(title?.wording[resume.language] ?? "") ||
          "Untitled entry",
        value: "",
        archived: entry.archived || section.archived,
      });
      for (const field of entry.fields) {
        const currentRole =
          section.kind === "experience" && entry.ongoing && field.key === "end";
        add({
          id: field.id,
          list: { list: "fields", ...owner },
          label: currentRole
            ? CURRENT_ROLE_LABEL
            : sectionFieldLabel(field.key, section.kind),
          value: currentRole
            ? text(CURRENT_ROLE_WORDING, {})
            : field.type === "text"
              ? text(field.id, field.wording)
              : field.fact,
          archived: false,
        });
      }
      (entry.evidence ?? []).forEach((item, index) =>
        add({
          id: item.id,
          list: { list: "attachments", ...owner },
          label:
            records.get(item.entryId)?.name ||
            `${EVIDENCE_TERMS.item} ${index + 1}`,
          value: "",
          archived:
            item.archived || certificationArchived(document, item.entryId),
          certificationId: item.entryId,
        }),
      );
      entry.achievements.forEach((item, index) =>
        add({
          id: item.id,
          list: { list: "achievements", ...owner },
          label:
            item.name?.trim() ||
            `${CAREER_TERMS[section.kind].detail} ${index + 1}`,
          value: text(item.id, item.wording),
          archived: item.archived,
        }),
      );
      addLinks(entry.links, { list: "links", ...owner });
    }
  }
  return nodes;
}

export type ContentChoices = {
  /** Selected identities of one list. */
  order: (list: ReviewSelectionList) => string[];
  /** Whether the record's own checkbox is on, even inside an excluded owner. */
  own: (id: string, property?: EvidenceDetailKey) => boolean;
  /** Whether the record and every owner are included. */
  included: (id: string, property?: EvidenceDetailKey) => boolean;
};

/** Read individual checkboxes and effective inclusion from one resume selection.
 * @param document Shared career records.
 * @param content Saved or draft resume selection.
 * @param nodes Index returned by `contentNodes` for the same document.
 * @returns {ContentChoices} Cached readers for list order, own choices, and effective inclusion.
 * @example contentChoices(document, resume, nodes).included("release_dashboard")
 */
export function contentChoices(
  document: CareerDocument,
  content: ResumeContent,
  nodes: ReadonlyMap<string, ContentNode>,
): ContentChoices {
  const lists = new Map<string, { ids: string[]; members: Set<string> }>();
  const read = (list: ReviewSelectionList) => {
    const key = contentListKey(list);
    let value = lists.get(key);
    if (!value) {
      const ids = contentListIds(document, content, list);
      value = { ids, members: new Set(ids) };
      lists.set(key, value);
    }
    return value;
  };
  const own: ContentChoices["own"] = (id, property) => {
    const node = nodes.get(id);
    if (!node) return false;
    if (!node.list) return content.summaryIncluded ?? true;
    if (!property) return read(node.list).members.has(id);
    const hidden = content.selection.find(
      ({ sectionId }) => sectionId === node.list?.sectionId,
    )?.hiddenEvidenceDetails;
    return !(hidden && Object.hasOwn(hidden, id) && hidden[id][property]);
  };
  const included: ContentChoices["included"] = (id, property) => {
    if (property) return own(id, property) && included(id);
    const owner = contentOwner(nodes.get(id));
    return own(id) && (owner === undefined || included(owner));
  };
  return { order: (list) => read(list).ids, own, included };
}

/** Name the record whose inclusion a record depends on.
 * @param node Indexed Content & order record.
 * @returns {string | undefined} Entry ID for details, section ID for entries, or undefined at the top level.
 * @example contentOwner(nodes.get("release_dashboard")) // "projects"
 */
export function contentOwner(node: ContentNode | undefined) {
  return node?.list?.entryId ?? node?.list?.sectionId;
}

/** Identify a sortable list independently of object identity.
 * @param list List and its owners.
 * @returns {string} Stable key.
 * @example contentListKey({ list: "entries", sectionId: "projects" })
 */
export function contentListKey(list: ReviewSelectionList): string {
  return [list.list, list.sectionId, list.entryId].join("/");
}
