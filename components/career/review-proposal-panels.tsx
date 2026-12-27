"use client";

import { useId } from "react";

import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ProposalImport } from "@/hooks/review/use-proposal-import";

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
  return (
    <FieldGroup className="gap-5">
      {!available && (
        <p role="alert">This resume or workspace is no longer available.</p>
      )}
      {proposal && (
        <p role="status" className="wrap-anywhere">
          Proposal added · Review {proposal.reviewId} ·{" "}
          {proposal.edits.length === 1
            ? "1 suggestion"
            : `${proposal.edits.length} suggestions`}
        </p>
      )}
      <Field data-invalid={Boolean(proposals.error) || undefined}>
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
          aria-invalid={Boolean(proposals.error) || undefined}
          aria-describedby={proposals.error ? `${prefix}-error` : undefined}
          value={proposals.text}
          onChange={(event) => proposals.setText(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${prefix}-file`}>
          Or choose the proposal file
        </FieldLabel>
        <Input
          id={`${prefix}-file`}
          type="file"
          accept=".json,application/json"
          disabled={!available}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            // Clearing the input lets the same corrected file be chosen again.
            event.currentTarget.value = "";
            if (file) void proposals.readFile(file);
          }}
        />
      </Field>
      {proposals.reading && <p role="status">Reading proposal…</p>}
      {proposals.error && (
        <p
          id={`${prefix}-error`}
          role="alert"
          className="text-sm text-destructive"
        >
          {proposals.error}
        </p>
      )}
      {proposals.missingOriginal && (
        <Field>
          <FieldLabel htmlFor={`${prefix}-original`}>
            Original review JSON
          </FieldLabel>
          <Input
            id={`${prefix}-original`}
            type="file"
            accept=".json,application/json"
            aria-describedby={`${prefix}-original-help`}
            disabled={!available}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void proposals.readOriginal(file);
            }}
          />
          <FieldDescription id={`${prefix}-original-help`}>
            Choose the review JSON you gave your AI.{" "}
            {proposals.focused
              ? "Verso needs it to check every suggestion against the areas you chose."
              : "Verso needs it to check Content & order, Layout, and Career details suggestions. You can review Wording suggestions without it."}
          </FieldDescription>
        </Field>
      )}
      {proposals.readingOriginal && (
        <p role="status">Reading original review…</p>
      )}
      {proposals.originalError && (
        <p role="alert" className="text-sm text-destructive">
          {proposals.originalError}
        </p>
      )}
    </FieldGroup>
  );
}
