import { z } from "zod";

import { careerIdSchema } from "@/lib/career/model";
import { recordKey } from "@/lib/career/resume-review";
import type { RichText } from "@/lib/career/wording";
import {
  CAREER_ENTRY_LIMIT,
  CAREER_LIMITS,
  type CareerDocument,
  type CareerEntry,
  type CareerField,
  type CareerLink,
} from "@/types-and-constants/career";

export const CAREER_GOALS = {
  add: "Add information",
  improve: "Improve and correct",
  translate: "Translate",
} as const;

export type CareerGoal = keyof typeof CAREER_GOALS;

/** What the user chose to share. Every record is off unless it is listed. */
export const careerShareSelectionSchema = z.strictObject({
  goals: z.array(z.enum(["add", "improve", "translate"])).max(3),
  /** Name, contact values, and profile links. */
  contact: z.boolean(),
  summary: z.boolean(),
  sectionIds: z.array(careerIdSchema).max(CAREER_LIMITS.sections),
  entryIds: z.array(careerIdSchema).max(CAREER_ENTRY_LIMIT),
  /** Archived details and links inside shared entries. */
  archived: z.boolean(),
});

export type CareerShareSelection = z.infer<typeof careerShareSelectionSchema>;

type SharedField = { id: string; key: string } & (
  | { wording: CareerField["wording"] }
  | { fact: string }
  /** The user withheld the value; only its presence is known. */
  | { notShared: true; filled: boolean }
);
type SharedLink = {
  id: string;
  name?: string;
  url: string;
  label: CareerLink["label"];
  archived?: true;
};

/** Career details as an AI receives them. Text is keyed by content language. */
export type CareerDetailsExport = {
  format: "verso.career-details";
  schemaVersion: 1;
  handoffId: string;
  workspaceId: string;
  revision: number;
  /** Some saved records were left out. */
  partial: boolean;
  languages: CareerDocument["languages"];
  profile: {
    id: string;
    fields: SharedField[];
    links: SharedLink[] | { notShared: true; count: number };
  };
  summary:
    | {
        id: string;
        heading: Record<string, string>;
        wording: Record<string, RichText>;
      }
    | { id: string; notShared: true; filled: boolean };
  sections: {
    id: string;
    kind: CareerDocument["sections"][number]["kind"];
    name: string;
    heading: Record<string, string>;
    archived?: true;
    entries: {
      id: string;
      name: string;
      archived?: true;
      ongoing?: true;
      fields: SharedField[];
      achievements: {
        id: string;
        name?: string;
        wording: Record<string, RichText>;
        archived?: true;
      }[];
      links: SharedLink[];
      certifications?: string[];
    }[];
  }[];
};

/** Select every active record without contact details.
 * @param document Saved workspace.
 * @returns {CareerShareSelection} Default sharing choice.
 * @example defaultShareSelection(head.document).contact // false
 */
export function defaultShareSelection(
  document: CareerDocument,
): CareerShareSelection {
  const sections = document.sections.filter(({ archived }) => !archived);
  return {
    goals: ["add", "improve"],
    contact: false,
    summary: true,
    sectionIds: sections.map(({ id }) => id),
    entryIds: sections.flatMap(({ entries }) =>
      entries.filter(({ archived }) => !archived).map(({ id }) => id),
    ),
    archived: false,
  };
}

/** Select one section with its active entries and nothing else.
 * @param document Saved workspace.
 * @param sectionId Section the user started from.
 * @returns {CareerShareSelection} Sharing choice without profile or summary values.
 * @example sectionShareSelection(head.document, "experience").sectionIds // ["experience"]
 */
export function sectionShareSelection(
  document: CareerDocument,
  sectionId: string,
): CareerShareSelection {
  const all = defaultShareSelection(document);
  const entries = new Set(
    document.sections
      .find(({ id }) => id === sectionId)
      ?.entries.map(({ id }) => id),
  );
  return {
    ...all,
    summary: false,
    sectionIds: all.sectionIds.filter((id) => id === sectionId),
    entryIds: all.entryIds.filter((id) => entries.has(id)),
  };
}

/** Decide whether a workspace holds anything an AI could improve.
 * @param document Saved workspace.
 * @returns {boolean} True when no entry, summary, profile value, or profile link is filled in.
 * @example isCareerEmpty(createCareerDocument()) // true
 */
export function isCareerEmpty({
  profile,
  summary,
  sections,
}: CareerDocument): boolean {
  return (
    !sections.some(({ entries }) => entries.length) &&
    !profile.links.length &&
    !profile.fields.some(isFilled) &&
    !Object.values(summary.wording).some((value) => value.length)
  );
}

const isFilled = ({ fact, wording }: CareerField) =>
  !!fact || Object.values(wording).some(Boolean);

/** Build the exact Career details file the user chose to share.
 * Only listed properties are copied, so later workspace data is never included by accident.
 * @param document Saved workspace.
 * @param identity Handoff, workspace, and revision the proposal quotes.
 * @param selection User's sharing choice.
 * @returns {CareerDetailsExport} JSON-safe details.
 * @example exportCareerDetails(head.document, { handoffId, workspaceId, revision }, selection)
 */
export function exportCareerDetails(
  document: CareerDocument,
  identity: { handoffId: string; workspaceId: string; revision: number },
  selection: CareerShareSelection,
): CareerDetailsExport {
  const sectionIds = new Set(selection.sectionIds);
  const entryIds = new Set(selection.entryIds);
  let partial = !selection.contact || !selection.summary;
  /** Keep the records of one list that the archive choice allows. */
  const visible = <T extends { archived: boolean }>(items: T[]) =>
    items.filter(({ archived }) => {
      const keep = !archived || selection.archived;
      partial ||= !keep;
      return keep;
    });
  const archived = (item: { archived: boolean }) =>
    item.archived ? { archived: true as const } : {};
  const named = ({ name }: { name?: string }) => (name ? { name } : {});
  const field = ({ id, key, type, fact, wording }: CareerField): SharedField =>
    type === "text" ? { id, key, wording } : { id, key, fact };
  const link = (item: CareerLink): SharedLink => ({
    id: item.id,
    ...named(item),
    url: item.url,
    label: item.label,
    ...archived(item),
  });
  const entry = (item: CareerEntry) => {
    const certifications = (item.evidence ?? []).filter(
      (attachment) => !attachment.archived && entryIds.has(attachment.entryId),
    );
    return {
      id: item.id,
      name: item.name,
      ...archived(item),
      ...(item.ongoing && { ongoing: true as const }),
      fields: item.fields.map(field),
      achievements: visible(item.achievements).map((detail) => ({
        id: detail.id,
        ...named(detail),
        wording: detail.wording,
        ...archived(detail),
      })),
      links: visible(item.links).map(link),
      ...(certifications.length && {
        certifications: certifications.map(({ entryId }) => entryId),
      }),
    };
  };
  const { profile, summary } = document;
  const sections = document.sections.flatMap((section) => {
    const entries = section.entries.filter(({ id }) => entryIds.has(id));
    partial ||= entries.length !== section.entries.length;
    if (!sectionIds.has(section.id) && !entries.length) {
      partial = true;
      return [];
    }
    return [
      {
        id: section.id,
        kind: section.kind,
        name: section.name,
        heading: section.heading,
        ...archived(section),
        entries: entries.map(entry),
      },
    ];
  });
  const shared = {
    profile: {
      id: profile.id,
      fields: profile.fields.map((item) =>
        selection.contact
          ? field(item)
          : {
              id: item.id,
              key: item.key,
              notShared: true as const,
              filled: isFilled(item),
            },
      ),
      links: selection.contact
        ? visible(profile.links).map(link)
        : { notShared: true as const, count: profile.links.length },
    },
    summary: selection.summary
      ? {
          id: summary.id,
          heading: summary.heading ?? {},
          wording: summary.wording,
        }
      : {
          id: summary.id,
          notShared: true as const,
          filled: Object.values(summary.wording).some((value) => value.length),
        },
  };
  return {
    format: "verso.career-details",
    schemaVersion: 1,
    ...identity,
    partial,
    languages: document.languages,
    ...shared,
    sections,
  };
}

/** List the records whose permanent deletion ends a share.
 * @param details Exported details.
 * @returns {string[]} Section and entry keys, as `removedRecords` names them.
 * @example sharedRecords(details) // ["experience", "experience/northwind"]
 */
export function sharedRecords({ sections }: CareerDetailsExport): string[] {
  return sections.flatMap(({ id: sectionId, entries }) => [
    recordKey({ sectionId }),
    ...entries.map(({ id: entryId }) => recordKey({ sectionId, entryId })),
  ]);
}

/** Collect every ID a proposal may name after this share.
 * @param details Exported details.
 * @returns {Set<string>} IDs of shared records whose values were included.
 * @example sharedIds(details).has("role_title")
 */
export function sharedIds(details: CareerDetailsExport): Set<string> {
  const ids = new Set<string>();
  const add = (items: { id: string }[]) =>
    items.forEach(({ id }) => ids.add(id));
  add(details.profile.fields.filter((field) => !("notShared" in field)));
  if (Array.isArray(details.profile.links)) add(details.profile.links);
  if (!("notShared" in details.summary)) ids.add(details.summary.id);
  for (const section of details.sections) {
    ids.add(section.id);
    for (const entry of section.entries) {
      ids.add(entry.id);
      add(entry.fields);
      add(entry.achievements);
      add(entry.links);
    }
  }
  return ids;
}
