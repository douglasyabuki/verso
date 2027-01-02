import { type CareerDetailsExport, sharedIds } from "@/lib/career/career-share";
import {
  type CareerChange,
  careerProposalIds,
  type CareerProposalRow,
  careerProposalRows,
  changeLanguages,
  readCareerProposal,
} from "@/lib/career/career-update-proposal";
import { builtinFieldType, createCareerDocument } from "@/lib/career/model";
import type {
  CareerDocument,
  CareerEntry,
  CareerField,
  CareerLink,
} from "@/types-and-constants/career";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";

/** One problem an AI can correct before the user reviews its proposal. */
export type CareerProposalIssue = {
  changeId: string;
  code:
    | "not_shared"
    | "unknown_key"
    | "before_mismatch"
    | "possible_duplicate"
    | "archived"
    | "invalid";
  message: string;
};

export type CheckedCareerProposal = {
  handoffId: string;
  proposalId: string;
  changes: number;
  additions: number;
  questions: number;
  issues: CareerProposalIssue[];
};

/** Rebuild a workspace that holds only what one share contains.
 * Checking against it cannot reveal anything the AI did not already receive.
 * @param details Shared details, or null when nothing was shared.
 * @param tags Languages to accept when nothing was shared, because their setup is unknown to the AI.
 * @returns {CareerDocument} Partial workspace for comparison only; never save it.
 * @example sharedDocument(null, ["en-US"]).sections // []
 */
function sharedDocument(
  details: CareerDetailsExport | null,
  tags: readonly string[],
): CareerDocument {
  const empty = createCareerDocument();
  if (!details)
    return {
      ...empty,
      languages: tags.length
        ? tags.map((tag) => ({ tag, active: true }))
        : empty.languages,
      sections: [],
    };
  const field = (
    item: CareerDetailsExport["profile"]["fields"][number],
  ): CareerField => {
    const known = builtinFieldType(item.key);
    const base = { id: item.id, key: item.key, fact: "", wording: {} };
    if ("wording" in item)
      return { ...base, type: "text", wording: item.wording };
    if ("fact" in item)
      return {
        ...base,
        type: known === "text" ? "credential" : known,
        fact: item.fact,
      };
    return { ...base, type: known };
  };
  const link = (
    item: CareerDetailsExport["sections"][number]["entries"][number]["links"][number],
  ): CareerLink => ({ ...item, archived: item.archived ?? false });
  const { profile, summary } = details;
  return {
    ...empty,
    languages: details.languages,
    profile: {
      ...empty.profile,
      id: profile.id,
      fields: profile.fields.map(field),
      links: Array.isArray(profile.links) ? profile.links.map(link) : [],
    },
    summary: {
      id: summary.id,
      heading: "heading" in summary ? summary.heading : {},
      wording: "wording" in summary ? summary.wording : {},
    },
    sections: details.sections.map((section) => ({
      id: section.id,
      kind: section.kind,
      icon: defaultSectionIcons[section.kind],
      name: section.name,
      heading: section.heading,
      archived: section.archived ?? false,
      entries: section.entries.map((entry): CareerEntry => ({
        id: entry.id,
        name: entry.name,
        archived: entry.archived ?? false,
        ...(entry.ongoing && { ongoing: true }),
        fields: entry.fields.map(field),
        achievements: entry.achievements.map((item) => ({
          ...item,
          archived: item.archived ?? false,
        })),
        links: entry.links.map(link),
      })),
    })),
  };
}

/** List the records one change refers to.
 * @param change Suggested change.
 * @returns Saved IDs and keys of new records; the change's own key is left out.
 * @example references(change).ids // ["role"]
 */
function references(change: CareerChange) {
  const values: object[] = [];
  if (change.op === "addEntry") values.push(change.section);
  if (change.op === "addItem") values.push(change.owner);
  if (change.op === "attachCertification")
    values.push(change.language, change.certification);
  if (change.op === "set")
    values.push("entry" in change.target ? change.target.entry : change.target);
  return {
    ids: values.flatMap((value) => ("id" in value ? [value.id as string] : [])),
    keys: values.flatMap((value) =>
      "key" in value ? [value.key as string] : [],
    ),
  };
}

/** Explain why a change depends on saved details that the AI did not receive.
 * @param change Suggested change.
 * @param details Shared details, or null when nothing was shared.
 * @param shared IDs from `sharedIds`.
 * @returns {string | null} Reason, or null when the change uses only shared or new records.
 * @example unshared(change, null, new Set())
 */
function unshared(
  change: CareerChange,
  details: CareerDetailsExport | null,
  shared: ReadonlySet<string>,
): string | null {
  const unknown =
    "This record is not in the details the user shared with you. Remove the change, or ask the user to send that record from Verso.";
  if (references(change).ids.some((id) => !shared.has(id))) return unknown;
  if (change.op !== "set") return null;
  const { target } = change;
  const value =
    "profile" in target
      ? details?.profile.fields.find(({ key }) => key === target.profile)
      : "summary" in target
        ? details?.summary
        : undefined;
  if (!("profile" in target || "summary" in target)) return null;
  if (value && !("notShared" in value)) return null;
  if (change.before !== null) return unknown;
  return value?.filled
    ? "This value already exists, and the user chose not to share it. Remove the change."
    : null;
}

const CODES: Partial<
  Record<CareerProposalRow["status"], CareerProposalIssue["code"]>
> = {
  duplicate: "possible_duplicate",
  stale: "before_mismatch",
  archived: "archived",
  missing: "unknown_key",
  invalid: "invalid",
};

/** Check a proposal using only what its AI was allowed to read.
 * @param source Proposal text.
 * @param workspaceId Destination workspace.
 * @param details Details of the share the proposal answers, or null without one.
 * @returns The counts and correctable issues; `refused` when nothing of it may be stored.
 * @example await checkCareerProposal(text, workspaceId, null)
 */
export async function checkCareerProposal(
  source: string,
  workspaceId: string,
  details: CareerDetailsExport | null,
): Promise<
  CheckedCareerProposal | { refused: string; issues: CareerProposalIssue[] }
> {
  const proposal = readCareerProposal(source);
  if (typeof proposal === "string") return { refused: proposal, issues: [] };
  if (proposal.workspaceId !== undefined) {
    if (!details)
      return {
        refused:
          "No open share matches this handoffId. To add new records only, leave out workspaceId and revision. To change existing ones, ask the user to send their details from Verso again.",
        issues: [],
      };
    if (proposal.workspaceId !== details.workspaceId)
      return {
        refused: "Copy workspaceId and revision from the details you read.",
        issues: [],
      };
  }
  const changes = proposal.changes.flatMap((item) =>
    "change" in item ? [item.change] : [],
  );
  const shared = details ? sharedIds(details) : new Set<string>();
  const blocked = changes.flatMap((change): CareerProposalIssue[] => {
    const message = unshared(change, details, shared);
    return message
      ? [{ changeId: change.id, code: "not_shared", message }]
      : [];
  });
  if (blocked.length)
    return {
      refused:
        "Verso stored nothing, because some changes need details the user did not share with you.",
      issues: blocked,
    };
  const rows = careerProposalRows(proposal, {
    workspaceId,
    document: sharedDocument(details, [
      ...new Set(
        changes.flatMap((change) =>
          change.op === "addLanguage" ? [] : changeLanguages(change),
        ),
      ),
    ]),
    ids: await careerProposalIds(workspaceId, proposal),
  });
  return {
    handoffId: proposal.handoffId,
    proposalId: proposal.proposalId,
    changes: rows.length,
    additions: rows.filter(({ kind }) => kind === "addition").length,
    questions: proposal.questions.length,
    issues: rows.flatMap(({ id, status, message }) => {
      const code = CODES[status];
      if (!code) return [];
      return [
        {
          changeId: id,
          code,
          message:
            code === "before_mismatch"
              ? "before does not match the details you read. Quote it exactly."
              : code === "unknown_key"
                ? "This change uses a key that is not in this proposal. That is fine only if you already sent it with the same handoffId."
                : (message ?? "This change cannot be used."),
        },
      ];
    }),
  };
}
