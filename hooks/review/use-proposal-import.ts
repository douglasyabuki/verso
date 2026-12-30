"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  type CareerImpact,
  reviewCareerImpact,
} from "@/lib/career/career-impact";
import { sameScope, sameScopedValues } from "@/lib/career/commit";
import {
  type ContentApprovals,
  reviewContentBatch,
} from "@/lib/career/content-proposal";
import {
  isFocusedProposal,
  type OriginalReview,
  originalReviewMismatch,
  readOriginalReview,
} from "@/lib/career/content-review";
import { layoutConflict, layoutKey } from "@/lib/career/layout-proposal";
import { resumeContentSchema } from "@/lib/career/model";
import {
  type ProposalConfirmations,
  type ProposalRow,
  readPastedProposal,
  readReviewProposal,
  type ReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import {
  type ProposalEditor,
  proposalEditor,
} from "@/lib/career/review-proposal-groups";
import type {
  CareerDocument,
  CareerDraft,
  CareerResume,
} from "@/types-and-constants/career";

/** Suggestions a connected AI app sent, with the exact review they answer. */
export type ReceivedProposal = {
  /** Stored review and the number of this set of suggestions. */
  id: string;
  number: number;
  /** When Verso deletes the stored copy. */
  keptUntil: string;
  proposal: ReviewProposal;
  original: OriginalReview;
};

export type ProposalSelection = {
  editor: ProposalEditor;
  proposal: ReviewProposal;
  original: OriginalReview | null;
  rows: ProposalRow[];
  language: string;
  confirmations: ProposalConfirmations;
  approvals: ContentApprovals;
  /** Career details impact exactly as the user confirmed it. */
  impact: CareerImpact | null;
  /** Clears the staged suggestions while keeping the files and other selections. */
  onStaged: () => void;
};

type ProposalImportOptions = {
  /** Changes whenever a new review starts; the previous import is discarded. */
  sessionId: number;
  /** Suggestions this session starts with, instead of a pasted proposal. */
  received?: ReceivedProposal;
  /** Whether the suggestions are on screen. */
  open: boolean;
  resumeId: string;
  document: CareerDocument;
  resume?: CareerResume;
  /** Overrides in the active Wording draft, and those it started from. */
  draft?: CareerResume["overrides"];
  baseline?: CareerResume["overrides"];
  /** Open form draft of any scope. */
  openDraft: CareerDraft | null;
  /** Find the review JSON this tab handed over for a proposal. */
  findOriginal: (proposal: ReviewProposal) => OriginalReview | null;
  /** The proposal can be reviewed without asking for another file. */
  onReady: () => void;
  onStage: (selection: ProposalSelection) => void;
};

/** Identify the value a row replaces; Content & order resolves its own conflicts. */
const targetOf = ({ change, layout, career, target }: ProposalRow) =>
  change
    ? undefined
    : layout
      ? `layout/${layoutKey(layout.key, layout.sectionId, layout.entryId, layout.fieldKey)}`
      : career
        ? `career/${career.id}/${career.property}`
        : `wording/${target?.row.id}`;

/** Whether selecting one suggestion has to clear another. */
const conflicting = (left: ProposalRow, right: ProposalRow) =>
  left.layout && right.layout
    ? layoutConflict(left.layout, right.layout)
    : targetOf(left) === targetOf(right);

/** Whether a proposal has edits that only the original review can verify.
 * Reviews with chosen areas need it for every edit, to confirm the areas. */
const needsOriginal = (proposal: ReviewProposal) =>
  proposal.edits.some(
    (item) =>
      "edit" in item &&
      (isFocusedProposal(proposal) || item.edit.area !== "Wording"),
  );

/** Name and size of a chosen file, for display. */
type ChosenFile = Pick<File, "name" | "size">;

export type ProposalImport = ReturnType<typeof useProposalImport>;

/** Own one imported proposal, its verified rows, and the customer's selections.
 * State survives step changes and staging, and resets with the session.
 * @param options Session identity, saved workspace, open drafts, original lookup and staging callback.
 * @returns Proposal, resolved rows, selection state, and operations for reading, selecting and staging. `pending` counts suggestions that could still be staged and `unread` marks pasted text that was not read.
 * @example const proposals = useProposalImport({ sessionId, open, resumeId, document, resume, openDraft, findOriginal, onReady, onStage })
 */
export function useProposalImport({
  sessionId,
  received,
  open,
  resumeId,
  document,
  resume,
  draft,
  baseline,
  openDraft,
  findOriginal,
  onReady,
  onStage,
}: ProposalImportOptions) {
  const readVersion = useRef(0);
  const originalVersion = useRef(0);
  const [session, setSession] = useState(sessionId);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<ReviewProposal | null>(null);
  // The file being read or rejected, apart from the one the proposal came from.
  const [attempt, setAttempt] = useState<ChosenFile | null>(null);
  const [proposalFile, setProposalFile] = useState<ChosenFile | null>(null);
  const [confirmedLanguage, setConfirmedLanguage] = useState("");
  const [confirmed, setConfirmed] = useState<ProposalConfirmations>({});
  const [selected, setSelected] = useState<number[]>([]);
  const [readingOriginal, setReadingOriginal] = useState(false);
  const [originalError, setOriginalError] = useState("");
  const [originalAttempt, setOriginalAttempt] = useState<ChosenFile | null>(
    null,
  );
  const [originalFile, setOriginalFile] = useState<OriginalReview | null>(null);
  // Each Content & order approval covers exactly the effects shown at that time.
  const [approvals, setApprovals] = useState<ContentApprovals>({});
  const language = resume?.language ?? "";
  const [confirmedImpact, setConfirmedImpact] = useState<CareerImpact | null>(
    null,
  );
  const clearSelection = () => {
    setConfirmed({});
    setConfirmedLanguage("");
    setSelected([]);
    setApprovals({});
    setConfirmedImpact(null);
  };
  if (session !== sessionId) {
    setSession(sessionId);
    setText("");
    setProposal(received?.proposal ?? null);
    setAttempt(null);
    setProposalFile(null);
    setOriginalAttempt(null);
    setError("");
    setReading(false);
    setOriginalFile(received?.original ?? null);
    setOriginalError("");
    setReadingOriginal(false);
    clearSelection();
  }
  // Closing or starting another review abandons files still being read.
  useEffect(
    () => () => {
      readVersion.current++;
      originalVersion.current++;
    },
    [sessionId],
  );
  // An untouched draft can predate the latest Save, so the saved values apply.
  const editedDraft = useMemo(
    () =>
      openDraft &&
      !sameScopedValues(openDraft.scope, openDraft.values, openDraft.baseline)
        ? openDraft
        : undefined,
    [openDraft],
  );
  const contentDraftOpen = openDraft?.scope === `resume-content/${resumeId}`;
  const contentValues = contentDraftOpen ? openDraft.values : undefined;
  const contentBase = contentDraftOpen ? openDraft.baseline : undefined;
  // Parsing creates new objects; keep them stable while the draft is unchanged.
  // An untouched draft can predate the latest Save, so the saved selection applies.
  const [contentDraft, contentBaseline] = useMemo(
    () =>
      sameScope(contentValues, contentBase)
        ? []
        : [contentValues, contentBase].map(
            (value) => resumeContentSchema.safeParse(value).data,
          ),
    [contentValues, contentBase],
  );
  const mismatch =
    proposal && originalFile && originalReviewMismatch(proposal, originalFile);
  const original = mismatch ? null : originalFile;
  const rows = useMemo(
    () =>
      proposal && resume
        ? reviewProposalRows(proposal, document, resume, draft, baseline, {
            original,
            draft: contentDraft,
            baseline: contentBaseline,
            open: editedDraft,
          })
        : [],
    [
      proposal,
      document,
      resume,
      draft,
      baseline,
      original,
      contentDraft,
      contentBaseline,
      editedDraft,
    ],
  );
  const batch = useMemo(
    () =>
      resume
        ? reviewContentBatch(rows, selected, document, resume, contentDraft)
        : null,
    [rows, selected, document, resume, contentDraft],
  );
  const careerScope = rows.find(
    (row) => row.career && selected.includes(row.index),
  )?.career?.scope;
  // A closed dialog keeps its confirmation without following each keystroke.
  const impactReview = useMemo(
    () =>
      open && language && careerScope
        ? reviewCareerImpact(
            document,
            rows.filter((row) => row.career && selected.includes(row.index)),
            language,
            editedDraft?.scope === careerScope ? editedDraft.values : undefined,
          )
        : null,
    [open, language, careerScope, document, rows, selected, editedDraft],
  );
  const impact =
    impactReview && "impact" in impactReview ? impactReview.impact : undefined;
  const languageReady = Boolean(
    language &&
    proposal &&
    (proposal.language ?? confirmedLanguage) === language,
  );

  // Drop confirmations as soon as their displayed values change, even if a later Save restores them.
  const currentConfirmations = Object.entries(confirmed).filter(
    ([index, value]) => sameScope(rows[Number(index)]?.confirmation, value),
  );
  if (currentConfirmations.length !== Object.keys(confirmed).length)
    setConfirmed(Object.fromEntries(currentConfirmations));
  if (confirmedLanguage && confirmedLanguage !== language)
    setConfirmedLanguage("");
  const expired = Object.entries(approvals).flatMap(([key, effects]) => {
    const index = Number(key);
    return rows[index]?.status === "eligible" &&
      sameScope(batch?.effects.get(index), effects)
      ? []
      : [index];
  });
  if (open && confirmedImpact && !sameScope(impact, confirmedImpact))
    setConfirmedImpact(null);
  if (expired.length) {
    setApprovals(
      Object.fromEntries(
        Object.entries(approvals).filter(
          ([index]) => !expired.includes(Number(index)),
        ),
      ),
    );
    setSelected(selected.filter((index) => !expired.includes(index)));
  }

  const selectable = (row: ProposalRow) =>
    row.status === "eligible" &&
    (!row.confirmation || sameScope(row.confirmation, confirmed[row.index]));
  const selection = rows.filter((row) => selected.includes(row.index));
  const selectionFor = (editor: ProposalEditor) =>
    selection.filter((row) => proposalEditor(row) === editor);
  const stage = (editor: ProposalEditor) => {
    if (!proposal) return;
    const staged = selectionFor(editor);
    onStage({
      editor,
      proposal,
      original,
      rows: staged,
      language,
      confirmations: confirmed,
      approvals,
      impact: confirmedImpact,
      onStaged: () => {
        if (editor === "career") setConfirmedImpact(null);
        const remaining = (index: number) =>
          !staged.some((row) => row.index === index);
        setSelected((previous) => previous.filter(remaining));
        setApprovals((previous) =>
          Object.fromEntries(
            Object.entries(previous).filter(([index]) =>
              remaining(Number(index)),
            ),
          ),
        );
      },
    });
  };
  /** Adopt a readable proposal; a failed read keeps the current one. */
  const adopt = (parsed: ReviewProposal | string, file: ChosenFile | null) => {
    if (typeof parsed === "string") {
      setError(parsed);
      return;
    }
    const known =
      findOriginal(parsed) ??
      (originalFile && !originalReviewMismatch(parsed, originalFile)
        ? originalFile
        : null);
    setError("");
    setText("");
    clearSelection();
    setOriginalError("");
    setOriginalFile(known);
    if (!known) setOriginalAttempt(null);
    setAttempt(null);
    setProposalFile(file);
    setProposal(parsed);
    if (known || !needsOriginal(parsed)) onReady();
  };
  const readFile = async (file: File) => {
    const version = ++readVersion.current;
    setError("");
    setAttempt(file);
    setReading(true);
    const parsed = await readReviewProposal(file, resumeId);
    if (version !== readVersion.current) return;
    setReading(false);
    adopt(parsed, file);
  };
  /** Abandon a file being read, or clear its error; the current proposal stays. */
  const clearFile = () => {
    readVersion.current++;
    setReading(false);
    setAttempt(null);
    setError("");
  };
  const readText = () => {
    readVersion.current++;
    setReading(false);
    setAttempt(null);
    adopt(readPastedProposal(text, resumeId), null);
  };
  const readOriginal = async (file: File) => {
    const version = ++originalVersion.current;
    setOriginalFile(null);
    setOriginalError("");
    setOriginalAttempt(file);
    setReadingOriginal(true);
    const parsed = await readOriginalReview(file);
    if (version !== originalVersion.current) return;
    setReadingOriginal(false);
    if (typeof parsed === "string") {
      setOriginalError(parsed);
      return;
    }
    setOriginalFile(parsed);
    if (proposal && !originalReviewMismatch(proposal, parsed)) onReady();
  };
  const clearOriginal = () => {
    originalVersion.current++;
    setReadingOriginal(false);
    setOriginalAttempt(null);
    setOriginalFile(null);
    setOriginalError("");
  };
  /** Select or clear one suggestion; alternatives for the same value replace each other. */
  const select = (row: ProposalRow, checked: boolean) => {
    if (row.change) {
      const next = { ...approvals };
      const effects = batch?.effects.get(row.index);
      if (checked && effects) next[row.index] = effects;
      else delete next[row.index];
      setApprovals(next);
      setSelected([
        ...selected.filter((index) => index !== row.index),
        ...(checked ? [row.index] : []),
      ]);
      return;
    }
    setSelected((previous) => [
      ...previous.filter(
        (index) =>
          index !== row.index &&
          (!checked || !rows[index] || !conflicting(rows[index], row)),
      ),
      ...(checked ? [row.index] : []),
    ]);
  };
  /** Select or clear a list, keeping current choices between alternatives.
   * Content & order approves what each inclusion adds in the full combination. */
  const selectAll = (group: ProposalRow[], checked: boolean) => {
    const own = group.map(({ index }) => index);
    const content = group.filter(
      (row) => row.change && row.status === "eligible",
    );
    const nextApprovals = Object.fromEntries(
      Object.entries(approvals).filter(
        ([index]) => !own.includes(Number(index)),
      ),
    );
    if (!checked || !resume) {
      setApprovals(nextApprovals);
      setSelected(selected.filter((index) => !own.includes(index)));
      return;
    }
    const review = (indexes: number[]) =>
      reviewContentBatch(rows, indexes, document, resume, contentDraft);
    const everything = content.map(({ index }) => index);
    // An owner that restores a record approves it, so its own row adds nothing.
    const { satisfied } = review(everything);
    const needed = everything.filter((index) => !satisfied.has(index));
    const { effects } = review(needed);
    for (const index of needed) nextApprovals[index] = effects.get(index) ?? [];
    const next = [
      ...selected.filter((index) => !everything.includes(index)),
      ...needed,
    ];
    for (const row of group)
      if (
        !row.change &&
        selectable(row) &&
        !next.some((index) => rows[index] && conflicting(rows[index], row))
      )
        next.push(row.index);
    setApprovals(nextApprovals);
    setSelected(next);
  };
  /** Count a list's distinct choices; alternatives for one value count once. */
  const progress = (group: ProposalRow[]) => {
    const own = group.filter(
      (row) => row.status === "eligible" && !batch?.satisfied.has(row.index),
    );
    const count = (list: ProposalRow[]) =>
      new Set(list.map((row) => targetOf(row) ?? row.index)).size;
    const usable = own.filter(selectable);
    return {
      total: count(own),
      available: count(usable),
      chosen: count(own.filter((row) => selected.includes(row.index))),
      unconfirmed: own.length - usable.length,
    };
  };
  /** Confirm or withdraw the override change a row displays. */
  const confirm = (row: ProposalRow, checked: boolean) => {
    const next = { ...confirmed };
    if (checked && row.confirmation) next[row.index] = row.confirmation;
    else delete next[row.index];
    setConfirmed(next);
  };
  const stageable = (editor: ProposalEditor) => {
    const staged = selectionFor(editor);
    return (
      languageReady &&
      staged.length > 0 &&
      staged.every(selectable) &&
      !(editor === "content" && batch?.issues.size) &&
      !(editor === "career" && !confirmedImpact)
    );
  };

  return {
    text,
    setText,
    reading,
    error,
    proposal,
    /** File being read, or rejected with `error`. */
    attempt,
    /** File the current proposal came from; null when pasted or received. */
    proposalFile,
    readFile,
    clearFile,
    readText,
    readOriginal,
    originalAttempt,
    clearOriginal,
    readingOriginal,
    originalError: originalError || mismatch || "",
    /** Whether suggestions stay manual until the original review is chosen. */
    missingOriginal: Boolean(proposal && !original && needsOriginal(proposal)),
    /** Whether even Wording suggestions need the original review. */
    focused: Boolean(proposal && isFocusedProposal(proposal)),
    rows,
    batch,
    selected,
    select,
    selectAll,
    progress,
    selectable,
    confirmed,
    confirm,
    language,
    languageReady,
    confirmLanguage: (checked: boolean) =>
      setConfirmedLanguage(checked ? language : ""),
    careerScope,
    impact,
    impactError:
      impactReview && "error" in impactReview ? impactReview.error : undefined,
    impactConfirmed: Boolean(confirmedImpact),
    confirmImpact: (checked: boolean) =>
      setConfirmedImpact(checked && impact ? impact : null),
    stageable,
    stage,
    pending: rows.filter(({ status }) => status === "eligible").length,
    unread: text.trim() !== "",
  };
}
