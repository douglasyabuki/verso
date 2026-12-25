"use client";

import {
  Check,
  CircleAlert,
  ClipboardList,
  FilePenLine,
  FileX2,
  ListOrdered,
  Pencil,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { sameScope } from "@/lib/career/commit";
import {
  type ContentApprovals,
  type ContentEffect,
  type ContentEffectItem,
  reviewContentBatch,
} from "@/lib/career/content-proposal";
import {
  type OriginalReview,
  originalReviewMismatch,
  readOriginalReview,
} from "@/lib/career/content-review";
import { resumeContentSchema } from "@/lib/career/model";
import {
  type ProposalConfirmations,
  type ProposalRow,
  readReviewProposal,
  type ReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { type RichText, wordingSpans, wordingText } from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerDraft,
  CareerResume,
} from "@/types-and-constants/career";

export type ProposalSelection = {
  editor: "wording" | "content";
  proposal: ReviewProposal;
  original: OriginalReview | null;
  rows: ProposalRow[];
  language: string;
  confirmations: ProposalConfirmations;
  approvals: ContentApprovals;
  /** Clears the staged suggestions while keeping the files and other selections. */
  onStaged: () => void;
};

const statuses = {
  eligible: { label: "Ready to select", icon: Check },
  manual: { label: "Manual recommendation", icon: ClipboardList },
  malformed: { label: "Invalid edit", icon: CircleAlert },
  mismatch: { label: "Does not match original review", icon: FileX2 },
  stale: { label: "Stale", icon: CircleAlert },
  applied: { label: "Already applied", icon: Check },
  local: { label: "Edited in your draft", icon: Pencil },
};
const sources = { custom: "Custom", inherited: "Inherited" };

function WordingValue({ value }: { value: RichText }) {
  if (!wordingText(value) && !wordingSpans(value).some(({ href }) => href))
    return <em>Blank</em>;
  return wordingSpans(value).map(({ text, emphasis, bold, href }, index) => {
    const content = bold ? <strong>{text}</strong> : text;
    return (
      <span key={index}>
        {emphasis ? <em>{content}</em> : content}
        {href && <> ({href})</>}
      </span>
    );
  });
}

function WordingComparison({
  label,
  wording,
}: {
  label: string;
  wording: NonNullable<ProposalRow["saved"]>;
}) {
  return (
    <div>
      <dt className="font-medium">
        {label} · {sources[wording.source]}
      </dt>
      <dd className="wrap-anywhere whitespace-pre-wrap">
        {wording.value === "" && wording.source === "custom" ? (
          <em>Intentional blank</em>
        ) : (
          <WordingValue value={wording.value} />
        )}
      </dd>
    </div>
  );
}

function EffectItem({ item }: { item: ContentEffectItem }) {
  return (
    <>
      {item.removed ? <s>{item.label}</s> : item.label}
      {item.value && (
        <span className="text-muted-foreground"> · {item.value}</span>
      )}
      {item.removed && " · Left out by another selected suggestion"}
    </>
  );
}

function InclusionEffects({
  section,
  effects,
}: {
  section: boolean;
  effects: ContentEffect[];
}) {
  return (
    <div className="flex flex-col gap-2 wrap-anywhere">
      <h4 className="font-medium">
        {section ? "Entries this section will restore" : "This will add"}
      </h4>
      {effects.length === 0 && <p>No entries will be restored.</p>}
      <ul className="flex flex-col gap-3">
        {effects.map((effect) => (
          <li key={effect.id} className="flex flex-col gap-1">
            <p className="font-medium">
              <EffectItem item={effect} />
            </p>
            {!effect.removed &&
              effect.groups.map((group) => (
                <div key={group.label}>
                  <p className="text-muted-foreground">{group.label}</p>
                  <ul className="list-disc ps-5">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <EffectItem item={item} />
                        {!item.removed && Boolean(item.details?.length) && (
                          <ul className="list-disc ps-5">
                            {item.details?.map((detail) => (
                              <li key={detail.id}>
                                <EffectItem item={detail} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReviewProposalDialog({
  open,
  busy,
  notice,
  resumeId,
  document,
  resume,
  draft,
  baseline,
  contentDraft: openContentDraft,
  revision,
  onClose,
  onStage,
}: {
  open: boolean;
  busy: boolean;
  notice: string;
  resumeId: string;
  document: CareerDocument;
  resume?: CareerResume;
  draft?: CareerResume["overrides"];
  baseline?: CareerResume["overrides"];
  /** Open Content & order draft for this resume. */
  contentDraft: CareerDraft | null;
  revision: number;
  onClose: () => void;
  onStage: (selection: ProposalSelection) => void;
}) {
  const prefix = useId();
  const readVersion = useRef(0);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<ReviewProposal | null>(null);
  const [confirmedLanguage, setConfirmedLanguage] = useState("");
  const [confirmed, setConfirmed] = useState<ProposalConfirmations>({});
  const [selected, setSelected] = useState<number[]>([]);
  const originalVersion = useRef(0);
  const [readingOriginal, setReadingOriginal] = useState(false);
  const [originalError, setOriginalError] = useState("");
  const [originalFile, setOriginalFile] = useState<OriginalReview | null>(null);
  // Each Content & order approval covers exactly the effects shown at that time.
  const [approvals, setApprovals] = useState<ContentApprovals>({});
  const language = resume?.language ?? "";
  const contentValues = openContentDraft?.values;
  const contentBase = openContentDraft?.baseline;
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
    ],
  );
  const batch = useMemo(
    () =>
      resume
        ? reviewContentBatch(rows, selected, document, resume, contentDraft)
        : null,
    [rows, selected, document, resume, contentDraft],
  );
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
  const wordingSelection = selection.filter((row) => !row.change);
  const contentSelection = selection.filter((row) => row.change);
  const stage = (editor: ProposalSelection["editor"]) => {
    if (!proposal) return;
    const staged = editor === "wording" ? wordingSelection : contentSelection;
    onStage({
      editor,
      proposal,
      original,
      rows: staged,
      language,
      confirmations: confirmed,
      approvals,
      onStaged: () => {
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
  const read = async (file: File) => {
    const version = ++readVersion.current;
    setProposal(null);
    setConfirmed({});
    setConfirmedLanguage("");
    setSelected([]);
    setApprovals({});
    setError("");
    setReading(true);
    const parsed = await readReviewProposal(file, resumeId);
    if (version !== readVersion.current) return;
    if (typeof parsed === "string") setError(parsed);
    else setProposal(parsed);
    setReading(false);
  };
  const readOriginal = async (file: File) => {
    const version = ++originalVersion.current;
    setOriginalFile(null);
    setOriginalError("");
    setReadingOriginal(true);
    const parsed = await readOriginalReview(file);
    if (version !== originalVersion.current) return;
    if (typeof parsed === "string") setOriginalError(parsed);
    else setOriginalFile(parsed);
    setReadingOriginal(false);
  };
  const close = () => {
    readVersion.current++;
    originalVersion.current++;
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] data-[size=default]:max-w-3xl data-[size=default]:sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import review proposals</DialogTitle>
          <DialogDescription>
            Review a local JSON file for {resume?.name || "this resume"}. Stage
            selected suggestions in Wording or Content &amp; order, then preview
            and Save in each editor.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-auto p-1">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor={`${prefix}-file`}>
                Review proposal JSON
              </FieldLabel>
              <Input
                id={`${prefix}-file`}
                type="file"
                accept=".json,application/json"
                disabled={busy || !resume}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void read(file);
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${prefix}-original`}>
                Original review JSON
              </FieldLabel>
              <Input
                id={`${prefix}-original`}
                type="file"
                accept=".json,application/json"
                aria-describedby={`${prefix}-original-help`}
                disabled={busy || !resume}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void readOriginal(file);
                }}
              />
              <FieldDescription id={`${prefix}-original-help`}>
                Needed only to stage Content &amp; order suggestions. Choose the
                review JSON you shared with your AI.
              </FieldDescription>
            </Field>
            {!resume && (
              <p role="alert">
                This resume or workspace is no longer available.
              </p>
            )}
            {reading && <p role="status">Reading proposal…</p>}
            {readingOriginal && <p role="status">Reading original review…</p>}
            {(error || notice) && <p role="alert">{error || notice}</p>}
            {(originalError || mismatch) && (
              <p role="alert">{originalError || mismatch}</p>
            )}
            {proposal && resume && (
              <>
                <p className="text-sm wrap-anywhere text-muted-foreground">
                  Review {proposal.reviewId} · Base revision{" "}
                  {proposal.baseRevision} · Saved revision {revision} · Resume
                  language {language}
                </p>
                {proposal.language && !languageReady && (
                  <p role="alert">
                    Proposal language {proposal.language} must match the
                    resume’s full tag, {language}.
                  </p>
                )}
                {!proposal.language && (
                  <Field orientation="horizontal">
                    <Checkbox
                      id={`${prefix}-language`}
                      checked={languageReady}
                      disabled={busy}
                      onCheckedChange={(checked) =>
                        setConfirmedLanguage(checked ? language : "")
                      }
                    />
                    <FieldLabel htmlFor={`${prefix}-language`}>
                      I confirm the proposed wording is for {language}
                    </FieldLabel>
                  </Field>
                )}
                {rows.length === 0 && <p>No edits in this proposal.</p>}
                {rows.map((row) => {
                  const { label, icon: Icon } = statuses[row.status];
                  const rowId = `${prefix}-${row.index}`;
                  const { edit } = row;
                  const fieldId = row.target?.row.id;
                  const isSelected = selected.includes(row.index);
                  const effects = batch?.effects.get(row.index);
                  const satisfiedBy = batch?.satisfied.get(row.index);
                  const issue = isSelected && batch?.issues.get(row.index);
                  return (
                    <section
                      key={row.index}
                      aria-labelledby={`${rowId}-heading`}
                      className="flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm"
                    >
                      <h3
                        id={`${rowId}-heading`}
                        className="font-medium wrap-anywhere"
                      >
                        {row.location}
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        <Badge variant="outline">
                          <Icon aria-hidden="true" data-icon="inline-start" />
                          {label}
                        </Badge>
                        {satisfiedBy && (
                          <Badge variant="outline">
                            <Check
                              aria-hidden="true"
                              data-icon="inline-start"
                            />
                            Satisfied by {satisfiedBy.owner} approval
                          </Badge>
                        )}
                        {row.target && !row.target.row.included && (
                          <Badge variant="outline">
                            <CircleAlert
                              aria-hidden="true"
                              data-icon="inline-start"
                            />
                            Excluded from PDF
                          </Badge>
                        )}
                        {row.target?.row.owner === "resume" && (
                          <Badge variant="outline">Resume-wide</Badge>
                        )}
                      </div>
                      {row.message && <p>{row.message}</p>}
                      {satisfiedBy && (
                        <p>
                          Including {satisfiedBy.label} already restores this
                          selection.
                        </p>
                      )}
                      {issue && <p role="alert">{issue}</p>}
                      {edit && row.status === "manual" && (
                        <p className="wrap-anywhere text-muted-foreground">
                          {[
                            edit.area,
                            edit.operation,
                            edit.target.settingKey,
                            edit.target.unit,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      {edit && (
                        <dl className="flex flex-col gap-2 wrap-anywhere">
                          {edit.area === "Wording" && (
                            <div>
                              <dt className="font-medium">Original source</dt>
                              <dd>
                                {edit.beforeSource
                                  ? sources[edit.beforeSource]
                                  : "Unknown"}
                              </dd>
                            </div>
                          )}
                          {row.saved && (
                            <WordingComparison
                              label="Saved wording"
                              wording={row.saved}
                            />
                          )}
                          {row.draft && (
                            <WordingComparison
                              label="Draft wording"
                              wording={row.draft}
                            />
                          )}
                          {row.selection ? (
                            <>
                              <div>
                                <dt className="font-medium">Original</dt>
                                <dd>{row.selection.original}</dd>
                              </div>
                              {row.selection.saved && (
                                <div>
                                  <dt className="font-medium">Saved now</dt>
                                  <dd>{row.selection.saved}</dd>
                                </div>
                              )}
                              <div>
                                <dt className="font-medium">Proposed</dt>
                                <dd>{row.selection.proposed}</dd>
                              </div>
                            </>
                          ) : row.proposed ? (
                            <WordingComparison
                              label="Proposed wording"
                              wording={row.proposed}
                            />
                          ) : (
                            <>
                              <div>
                                <dt className="font-medium">Before</dt>
                                <dd className="whitespace-pre-wrap">
                                  {typeof edit.before === "string"
                                    ? edit.before || "Blank"
                                    : JSON.stringify(edit.before)}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-medium">After</dt>
                                <dd className="whitespace-pre-wrap">
                                  {typeof edit.after === "string"
                                    ? edit.after || "Blank"
                                    : JSON.stringify(edit.after)}
                                </dd>
                              </div>
                            </>
                          )}
                          <div>
                            <dt className="font-medium">Reason</dt>
                            <dd>{edit.reason}</dd>
                          </div>
                        </dl>
                      )}
                      {row.change?.kind === "include" && effects && (
                        <InclusionEffects
                          section={
                            !edit?.target.entryId &&
                            Boolean(edit?.target.sectionId) &&
                            !edit?.target.fieldId
                          }
                          effects={effects}
                        />
                      )}
                      {row.confirmation && (
                        <Field orientation="horizontal">
                          <Checkbox
                            id={`${rowId}-confirm`}
                            disabled={busy}
                            checked={sameScope(
                              row.confirmation,
                              confirmed[row.index],
                            )}
                            onCheckedChange={(checked) => {
                              const next = { ...confirmed };
                              if (checked && row.confirmation)
                                next[row.index] = row.confirmation;
                              else delete next[row.index];
                              setConfirmed(next);
                            }}
                          />
                          <FieldLabel htmlFor={`${rowId}-confirm`}>
                            Confirm{" "}
                            {row.proposed?.source === "custom"
                              ? "replacing"
                              : "removing"}{" "}
                            this override
                          </FieldLabel>
                        </Field>
                      )}
                      {((row.status === "eligible" && !satisfiedBy) ||
                        isSelected) && (
                        <Field orientation="horizontal">
                          <Checkbox
                            id={`${rowId}-select`}
                            disabled={
                              busy ||
                              (!isSelected &&
                                (!languageReady || !selectable(row)))
                            }
                            checked={isSelected}
                            onCheckedChange={(checked) => {
                              if (row.change) {
                                const next = { ...approvals };
                                if (checked && effects)
                                  next[row.index] = effects;
                                else delete next[row.index];
                                setApprovals(next);
                                setSelected([
                                  ...selected.filter(
                                    (index) => index !== row.index,
                                  ),
                                  ...(checked ? [row.index] : []),
                                ]);
                                return;
                              }
                              setSelected((previous) => [
                                ...previous.filter(
                                  (index) =>
                                    index !== row.index &&
                                    (!checked ||
                                      Boolean(rows[index]?.change) ||
                                      rows[index]?.target?.row.id !== fieldId),
                                ),
                                ...(checked ? [row.index] : []),
                              ]);
                            }}
                          />
                          <FieldLabel htmlFor={`${rowId}-select`}>
                            Select suggestion
                          </FieldLabel>
                        </Field>
                      )}
                    </section>
                  );
                })}
                {Boolean(proposal.questions?.length) && (
                  <div className="text-sm wrap-anywhere">
                    <h3 className="font-medium">Questions from the review</h3>
                    <p className="whitespace-pre-wrap">
                      {proposal.questions?.join("\n")}
                    </p>
                  </div>
                )}
              </>
            )}
          </FieldGroup>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            Close
          </Button>
          <Button
            disabled={
              busy ||
              !languageReady ||
              !wordingSelection.length ||
              !wordingSelection.every(selectable)
            }
            onClick={() => stage("wording")}
          >
            <FilePenLine aria-hidden="true" data-icon="inline-start" />
            Stage selected in Wording
          </Button>
          <Button
            disabled={
              busy ||
              !languageReady ||
              !contentSelection.length ||
              !contentSelection.every(selectable) ||
              Boolean(batch?.issues.size)
            }
            onClick={() => stage("content")}
          >
            <ListOrdered aria-hidden="true" data-icon="inline-start" />
            Stage selected in Content &amp; order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
