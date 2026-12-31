"use client";

import { useId } from "react";

import { FileCard } from "@/components/shared/file-card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { Textarea } from "@/components/ui/textarea";
import type { ProposalImport } from "@/hooks/review/use-proposal-import";
import { ORIGINAL_REVIEW_BYTES } from "@/lib/career/content-review";
import { REVIEW_PROPOSAL_BYTES } from "@/lib/career/review-proposal";
import { JSON_FILES, mib } from "@/types-and-constants/career";

/** Take the agent's proposal as text or a file, and the original review if needed. */
export function ProposalAddPanel({
  proposals,
  available,
}: {
  proposals: ProposalImport;
  /** Whether the reviewed resume still exists in this workspace. */
  available: boolean;
}) {
  const prefix = useId();
  const { proposal } = proposals;
  const added =
    proposal &&
    `Proposal added · Review ${proposal.reviewId} · ${
      proposal.edits.length === 1
        ? "1 suggestion"
        : `${proposal.edits.length} suggestions`
    }`;
  // A rejected file explains itself on its card.
  const pasteError = proposals.attempt ? "" : proposals.error;
  return (
    <FieldGroup className="gap-5">
      {!available && (
        <p role="alert">This resume or workspace is no longer available.</p>
      )}
      {proposal && !proposals.proposalFile && (
        <p role="status" className="wrap-anywhere">
          {added}
        </p>
      )}
      <Field data-invalid={Boolean(pasteError) || undefined}>
        <FieldLabel htmlFor={`${prefix}-text`}>
          {proposal ? "Paste another proposal" : "Paste the proposal"}
        </FieldLabel>
        <Textarea
          id={`${prefix}-text`}
          rows={6}
          spellCheck={false}
          className="max-h-64 font-mono text-xs"
          placeholder={'{ "format": "verso.review-proposal", … }'}
          disabled={!available}
          aria-invalid={Boolean(pasteError) || undefined}
          aria-describedby={pasteError ? `${prefix}-error` : undefined}
          value={proposals.text}
          onChange={(event) => proposals.setText(event.target.value)}
        />
        {pasteError && (
          <FieldError id={`${prefix}-error`}>{pasteError}</FieldError>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${prefix}-file`}>
          Or choose the proposal file
        </FieldLabel>
        <FileDropzone
          id={`${prefix}-file`}
          accept={JSON_FILES}
          maxBytes={REVIEW_PROPOSAL_BYTES}
          disabled={!available}
          invalid={Boolean(proposals.attempt && proposals.error)}
          hint={`JSON · Up to ${mib(REVIEW_PROPOSAL_BYTES)}`}
          onSelect={([file]) => void proposals.readFile(file)}
        />
        {proposals.proposalFile && (
          <FileCard
            file={proposals.proposalFile}
            inputId={`${prefix}-file`}
            state="done"
            status={added}
          />
        )}
        {proposals.attempt && (
          <FileCard
            file={proposals.attempt}
            inputId={`${prefix}-file`}
            state={proposals.reading ? "processing" : "error"}
            status={proposals.reading ? "Reading proposal…" : "Not added"}
            error={proposals.error}
            onCancel={proposals.reading ? proposals.clearFile : undefined}
            onDismiss={proposals.reading ? undefined : proposals.clearFile}
          />
        )}
      </Field>
      {proposals.missingOriginal && (
        <Field>
          <FieldLabel htmlFor={`${prefix}-original`}>
            Original review JSON
          </FieldLabel>
          <FileDropzone
            id={`${prefix}-original`}
            size="sm"
            accept={JSON_FILES}
            maxBytes={ORIGINAL_REVIEW_BYTES}
            describedBy={`${prefix}-original-help`}
            disabled={!available}
            invalid={Boolean(proposals.originalError)}
            hint={`JSON · Up to ${mib(ORIGINAL_REVIEW_BYTES)}`}
            onSelect={([file]) => void proposals.readOriginal(file)}
          />
          <FieldDescription id={`${prefix}-original-help`}>
            Choose the review JSON you gave your AI.{" "}
            {proposals.focused
              ? "Verso needs it to check every suggestion against the areas you chose."
              : "Verso needs it to check Content & order, Layout, and Career details suggestions. You can review Wording suggestions without it."}
          </FieldDescription>
          {proposals.originalAttempt && (
            <FileCard
              file={proposals.originalAttempt}
              inputId={`${prefix}-original`}
              state={proposals.readingOriginal ? "processing" : "error"}
              status={
                proposals.readingOriginal
                  ? "Reading original review…"
                  : "Not used"
              }
              error={proposals.originalError}
              onCancel={
                proposals.readingOriginal ? proposals.clearOriginal : undefined
              }
              onDismiss={
                proposals.readingOriginal ? undefined : proposals.clearOriginal
              }
            />
          )}
        </Field>
      )}
      {proposals.originalError && !proposals.originalAttempt && (
        <p role="alert" className="text-sm text-destructive">
          {proposals.originalError}
        </p>
      )}
    </FieldGroup>
  );
}
