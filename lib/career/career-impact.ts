import { z } from "zod";

import {
  careerRecords,
  careerValue,
  mergeCareerEdits,
} from "@/lib/career/career-proposal";
import { sameScope } from "@/lib/career/commit";
import { type DraftChange, draftChanges } from "@/lib/career/draft-changes";
import { applyScope, readScope } from "@/lib/career/model";
import {
  type ResolvedResumeOutput,
  resolveResumeOutput,
} from "@/lib/career/render-input";
import { resumeSelectedIds } from "@/lib/career/resumes";
import type { ProposalRow } from "@/lib/career/review-proposal";
import { type RichText, sameWording } from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerResume,
  CareerUpdatePart,
} from "@/types-and-constants/career";
import {
  CURRENT_ROLE_LABEL,
  CURRENT_ROLE_WORDING,
} from "@/types-and-constants/career";

export type ImpactItem =
  | {
      kind: "text";
      id: string;
      label: string;
      /** Printed occurrences, empty when the record does not print. */
      before: RichText[];
      after: RichText[];
    }
  | {
      kind: "destination";
      id: string;
      label: string;
      before: string[];
      after: string[];
    }
  /** Wording this resume keeps although the shared record changed. */
  | { kind: "override"; id: string; label: string; value: RichText }
  | {
      kind: "issue";
      id: string;
      label: string;
      message: string;
      resolved: boolean;
    }
  /** Another visible change, such as an icon chosen from a destination. */
  | { kind: "appearance" };

export type ResumeImpact = {
  resumeId: string;
  name: string;
  language: string;
  /** Whether the PDF can be generated before and after the change. */
  ready: { before: boolean; after: boolean };
  items: ImpactItem[];
};

/** Differences between two in-memory workspace states. */
export type CareerStateChange = {
  /** Shared values that differ, whether or not a resume prints them. */
  details: DraftChange[];
  /** Resumes with output, preserved wording, or readiness differences. */
  resumes: ResumeImpact[];
};

export type CareerImpact = {
  scope: string;
  /** Saved workspace to the existing draft; null without a local edit. */
  draft: CareerStateChange | null;
  /** Existing draft to the merged draft. */
  proposal: CareerStateChange;
  /** Saved workspace to the merged draft. */
  save: CareerStateChange;
};

type State = {
  document: CareerDocument;
  outputs: ResolvedResumeOutput[];
  records: ReturnType<typeof careerRecords>;
};

const savedStates = new WeakMap<CareerDocument, State>();

/** Resolve the saved workspace once, because each new selection compares against it.
 * @param document Latest saved workspace, which is never changed in place.
 * @returns {State} The saved state.
 * @example savedState(head.document)
 */
function savedState(document: CareerDocument): State {
  let state = savedStates.get(document);
  if (!state) savedStates.set(document, (state = resolveState(document)));
  return state;
}

/** Resolve every resume in one in-memory workspace state.
 * @param document Saved, drafted, or merged workspace.
 * @returns {State} The document with its record index and resolved output in resume order.
 * @example resolveState(head.document).outputs[0].ready
 */
function resolveState(document: CareerDocument): State {
  return {
    document,
    records: careerRecords(document),
    outputs: document.resumes.map(({ id }) =>
      resolveResumeOutput(document, id, null),
    ),
  };
}

/** Collect the text each record prints, ignoring link destinations in formatted prose.
 * @param output Resolved resume output, ready or blocked.
 * @returns {Map<string, RichText[]>} Printed occurrences by record ID.
 * @example printedText(output).get("northwind_title") // ["Software Engineer"]
 */
function printedText(output: ResolvedResumeOutput): Map<string, RichText[]> {
  const formatted = new Map(
    output.formatted.map(({ recordId, value }) => {
      const spans: Exclude<RichText, string> = [];
      for (const { href: _href, ...span } of value) {
        void _href;
        const last = spans.at(-1);
        if (last && last.bold === span.bold && last.emphasis === span.emphasis)
          last.text += span.text;
        else spans.push({ ...span, href: "" });
      }
      return [recordId, spans] as const;
    }),
  );
  const printed = new Map<string, RichText[]>();
  for (const { recordId, text } of output.provenance)
    printed.set(recordId, [
      ...(printed.get(recordId) ?? []),
      formatted.get(recordId) ?? text,
    ]);
  return printed;
}

/** Collect the clickable destinations each record prints.
 * @param output Resolved resume output, ready or blocked.
 * @returns {Map<string, string[]>} Destinations by record ID in output order.
 * @example linkDestinations(output).get("repository") // ["https://example.org"]
 */
function linkDestinations(output: ResolvedResumeOutput): Map<string, string[]> {
  const destinations = new Map<string, string[]>();
  for (const { recordId, url } of output.destinations)
    destinations.set(recordId, [...(destinations.get(recordId) ?? []), url]);
  return destinations;
}

/** Compare one resume's resolved output between two states.
 * @param resume Resume, whose own settings are equal in both states.
 * @param before Earlier state.
 * @param after Later state.
 * @param index Position of the resume in both states.
 * @param changed Shared records whose inherited wording, fact, or destination differs for this resume's language.
 * @returns {ResumeImpact | null} Distinguished differences, or null for an unaffected resume.
 * @example resumeImpact(resume, saved, merged, 0, new Set(["repository"]))
 */
function resumeImpact(
  resume: CareerResume,
  before: State,
  after: State,
  index: number,
  changed: ReadonlySet<string>,
): ResumeImpact | null {
  const [from, to] = [before.outputs[index], after.outputs[index]];
  const label = (id: string) =>
    (after.records.get(id) ?? before.records.get(id))?.path.join(" · ") ??
    (id === CURRENT_ROLE_WORDING ? CURRENT_ROLE_LABEL : "Shared record");
  const items: ImpactItem[] = [];
  const [oldText, newText] = [from, to].map(printedText);
  for (const id of new Set([...oldText.keys(), ...newText.keys()])) {
    const [left, right] = [oldText.get(id) ?? [], newText.get(id) ?? []];
    if (
      left.length !== right.length ||
      left.some((value, position) => !sameWording(value, right[position]))
    )
      items.push({
        kind: "text",
        id,
        label: label(id),
        before: left,
        after: right,
      });
  }
  const [oldLinks, newLinks] = [from, to].map(linkDestinations);
  for (const id of new Set([...oldLinks.keys(), ...newLinks.keys()])) {
    const [left, right] = [oldLinks.get(id) ?? [], newLinks.get(id) ?? []];
    if (!sameScope(left, right))
      items.push({
        kind: "destination",
        id,
        label: label(id),
        before: left,
        after: right,
      });
  }
  if (!items.length && !sameScope(from.resolved, to.resolved))
    items.push({ kind: "appearance" });

  const kept = [...changed].filter((id) => Object.hasOwn(resume.overrides, id));
  if (kept.length) {
    const selected = resumeSelectedIds(after.document, resume);
    for (const id of kept)
      // Certifications attached to a language print without their own selection.
      if (selected.has(id) || newText.has(id) || newLinks.has(id))
        items.push({
          kind: "override",
          id,
          label: label(id),
          value: resume.overrides[id],
        });
  }

  const issue = (
    { id, message, recordId }: ResolvedResumeOutput["issues"][number],
    resolved: boolean,
  ) =>
    items.push({
      kind: "issue",
      id,
      label: label(recordId),
      message,
      resolved,
    });
  for (const item of to.issues)
    if (
      !from.issues.some(
        ({ id, message }) => id === item.id && message === item.message,
      )
    )
      issue(item, false);
  for (const item of from.issues)
    if (!to.issues.some(({ id }) => id === item.id)) issue(item, true);
  return items.length
    ? {
        resumeId: resume.id,
        name: resume.name,
        language: resume.language,
        ready: { before: from.ready, after: to.ready },
        items,
      }
    : null;
}

/** Compare the shared values and every resume's output between two states.
 * @param before Earlier state.
 * @param after Later state.
 * @param scopes Career details Save scopes that differ.
 * @param language Exact language of the reviewed resume, used to label values.
 * @returns {CareerStateChange} Shared differences and only the affected resumes.
 * @example compareStates(saved, merged, ["entry/northwind"], "en-US")
 */
function compareStates(
  before: State,
  after: State,
  scopes: readonly string[],
  language: string,
): CareerStateChange {
  const values = new Map(
    scopes.map((scope) => [
      scope,
      {
        before: readScope(before.document, scope),
        after: readScope(after.document, scope),
      },
    ]),
  );
  const records = [...after.records.values()].filter((record) =>
    values.has(record.scope),
  );
  const changedIn = new Map<string, Set<string>>();
  const changedFor = (language: string) => {
    const known = changedIn.get(language);
    if (known) return known;
    const changed = new Set(
      records
        .filter((record) =>
          (["shared", "fact", "url"] as const).some(
            (property) =>
              !sameScope(
                careerValue(
                  values.get(record.scope)!.before,
                  record,
                  property,
                  language,
                ),
                careerValue(
                  values.get(record.scope)!.after,
                  record,
                  property,
                  language,
                ),
              ),
          ),
        )
        .map(({ id }) => id),
    );
    changedIn.set(language, changed);
    return changed;
  };
  return {
    details: scopes.flatMap((scope) =>
      draftChanges(
        {
          scope,
          baseline: values.get(scope)!.before,
          values: values.get(scope)!.after,
        },
        {
          language,
          sectionKind: records.find((record) => record.scope === scope)?.kind,
          reference: (id) => after.records.get(id)?.path.join(" · "),
        },
      ),
    ),
    resumes: after.document.resumes.flatMap((resume, index) => {
      const impact = resumeImpact(
        resume,
        before,
        after,
        index,
        changedFor(resume.language),
      );
      return impact ? [impact] : [];
    }),
  };
}

/** Explain why merged values cannot be saved, naming the field when it is known.
 * @param error Failure from the Save scope rules.
 * @param values Merged scope values.
 * @param document Saved workspace used for record names.
 * @returns {string} Readable validation message.
 * @example mergeError(error, values, document) // "Start date: Use a valid …"
 */
function mergeError(
  error: unknown,
  values: unknown,
  document: CareerDocument,
): string {
  if (!(error instanceof z.ZodError))
    return error instanceof Error
      ? error.message
      : "These values cannot be saved.";
  const { path, message } = error.issues[0];
  let node = values;
  for (const key of path) {
    if (!node || typeof node !== "object") break;
    node = (node as Record<PropertyKey, unknown>)[key];
    const id =
      node && typeof node === "object" && "id" in node ? node.id : undefined;
    const record =
      typeof id === "string" ? careerRecords(document).get(id) : undefined;
    if (record) return `${record.path.at(-1)}: ${message}`;
  }
  return message;
}

/** Merge selected edits into the live draft and describe what they change in every resume.
 * @param document Latest saved workspace.
 * @param reviewed Selected eligible rows for one Save scope.
 * @param language Exact language of the reviewed resume.
 * @param draft Edited values already open in that scope, if any.
 * @returns Merged scope values with the attributed impact, a validation message when the merged draft cannot be saved, or null for an unusable selection.
 * @example reviewCareerImpact(document, rows, "en-US", draft?.values)
 */
export function reviewCareerImpact(
  document: CareerDocument,
  reviewed: readonly ProposalRow[],
  language: string,
  draft?: unknown,
): { values: unknown; impact: CareerImpact } | { error: string } | null {
  const scope = reviewed[0]?.career?.scope;
  if (!scope) return null;
  const values = mergeCareerEdits(
    draft ?? readScope(document, scope),
    reviewed,
    document,
    language,
  );
  if (values === null) return null;
  try {
    const merged = resolveState(applyScope(document, scope, values));
    const saved = resolveState(document);
    const drafted =
      draft === undefined
        ? null
        : resolveState(applyScope(document, scope, draft));
    return {
      values,
      impact: {
        scope,
        draft: drafted && compareStates(saved, drafted, [scope], language),
        proposal: compareStates(drafted ?? saved, merged, [scope], language),
        save: compareStates(saved, merged, [scope], language),
      },
    };
  } catch (error) {
    return { error: mergeError(error, values, document) };
  }
}

/** Describe what a Career update changes in every resume before it is saved.
 * New records are not selected by existing resumes. A new profile link still
 * prints on a resume that shows all contact details, and appears here.
 * @param document Latest saved workspace.
 * @param parts Records of the update.
 * @returns {ResumeImpact[] | { error: string }} Only the affected resumes, or a message when the update cannot be saved.
 * @example reviewUpdateImpact(head.document, plan.parts)
 */
export function reviewUpdateImpact(
  document: CareerDocument,
  parts: CareerUpdatePart[],
): ResumeImpact[] | { error: string } {
  try {
    const next = applyScope(document, "career-update/impact", parts);
    if (!document.resumes.length) return [];
    return compareStates(
      savedState(document),
      resolveState(next),
      // Records that did not exist cannot have resume overrides.
      parts.flatMap(({ scope }) =>
        /^(profile$|summary$|entry\/|section\/)/.test(scope) ? [scope] : [],
      ),
      document.languages[0].tag,
    ).resumes;
  } catch (error) {
    return {
      error:
        error instanceof z.ZodError
          ? error.issues[0].message
          : error instanceof Error
            ? error.message
            : "These values cannot be saved.",
    };
  }
}
