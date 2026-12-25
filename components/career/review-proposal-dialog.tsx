"use client";

import {
  Check,
  CircleAlert,
  ClipboardList,
  FilePenLine,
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { sameScope } from "@/lib/career/commit";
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
  CareerResume,
} from "@/types-and-constants/career";

export type ProposalSelection = {
  proposal: ReviewProposal;
  rows: ProposalRow[];
  language: string;
  confirmations: ProposalConfirmations;
};

const statuses = {
  eligible: { label: "Ready to select", icon: Check },
  manual: { label: "Manual recommendation", icon: ClipboardList },
  malformed: { label: "Invalid edit", icon: CircleAlert },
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

export function ReviewProposalDialog({
  open,
  busy,
  notice,
  resumeId,
  document,
  resume,
  draft,
  baseline,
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
  const language = resume?.language ?? "";
  const rows = useMemo(
    () =>
      proposal && resume
        ? reviewProposalRows(proposal, document, resume, draft, baseline)
        : [],
    [proposal, document, resume, draft, baseline],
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

  const selectable = (row: ProposalRow) =>
    row.status === "eligible" &&
    (!row.confirmation || sameScope(row.confirmation, confirmed[row.index]));
  const selection = rows.filter((row) => selected.includes(row.index));
  const read = async (file: File) => {
    const version = ++readVersion.current;
    setProposal(null);
    setConfirmed({});
    setConfirmedLanguage("");
    setSelected([]);
    setError("");
    setReading(true);
    const parsed = await readReviewProposal(file, resumeId);
    if (version !== readVersion.current) return;
    if (typeof parsed === "string") setError(parsed);
    else setProposal(parsed);
    setReading(false);
  };
  const close = () => {
    readVersion.current++;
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
            selected suggestions in Wording, then preview and Save in the
            editor.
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
            {!resume && (
              <p role="alert">
                This resume or workspace is no longer available.
              </p>
            )}
            {reading && <p role="status">Reading proposal…</p>}
            {(error || notice) && <p role="alert">{error || notice}</p>}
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
                          {row.proposed ? (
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
                      {(row.status === "eligible" || isSelected) && (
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
                              setSelected((previous) => [
                                ...previous.filter(
                                  (index) =>
                                    index !== row.index &&
                                    (!checked ||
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
              !selection.length ||
              !selection.every(selectable)
            }
            onClick={() => {
              if (proposal)
                onStage({
                  proposal,
                  rows: selection,
                  language,
                  confirmations: confirmed,
                });
            }}
          >
            <FilePenLine aria-hidden="true" data-icon="inline-start" />
            Stage selected in Wording
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
