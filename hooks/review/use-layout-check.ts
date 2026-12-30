"use client";

import { useEffect, useRef, useState } from "react";

import { sameScopedValues } from "@/lib/career/commit";
import { buildLayoutPatch } from "@/lib/career/layout-proposal";
import { prepareResumeReview } from "@/lib/career/resume-review";
import type {
  ProposalConfirmations,
  ProposalRow,
} from "@/lib/career/review-proposal";
import { splitSections } from "@/lib/output/page-map";
import type { CareerController } from "@/stores/career/controller";
import { measureLayout } from "@/stores/output/layout-trials";
import {
  type LivePreview,
  ReviewPdfBlocked,
} from "@/stores/output/live-preview";
import type {
  CareerDocument,
  CareerDraft,
  CareerResume,
} from "@/types-and-constants/career";

type LayoutCheckState =
  | { kind: "idle" }
  | { kind: "checking" }
  | {
      kind: "ready";
      pages: number;
      /** Pages with the current draft or saved layout. */
      before: number;
      /** Printed headings of sections that continue on another page. */
      split: string[];
    }
  | { kind: "failed"; message: string };

export type LayoutCheck = {
  state: LayoutCheckState;
  /** Null while no suggestion is selected. */
  check: (() => void) | null;
};

type LayoutCheckOptions = {
  controller: CareerController;
  preview: LivePreview;
  document: CareerDocument;
  resume?: CareerResume;
  openDraft: CareerDraft | null;
  /** Selected Layout suggestions. */
  rows: readonly ProposalRow[];
  /** Accepted changes to custom styles. */
  confirmations: ProposalConfirmations;
};

/** Render selected Layout suggestions together to count their pages, without staging or saving.
 * @param options Workspace, PDF coordinator, reviewed resume, open draft and selected suggestions.
 * @returns {LayoutCheck} Result for exactly the current selection, resume and draft, and the operation that starts it.
 * @example const pageCheck = useLayoutCheck({ controller, preview, document, resume, openDraft, rows })
 */
export function useLayoutCheck({
  controller,
  preview,
  document,
  resume,
  openDraft,
  rows,
  confirmations,
}: LayoutCheckOptions): LayoutCheck {
  const draft =
    resume &&
    openDraft?.scope === `resume-layout/${resume.id}` &&
    !sameScopedValues(openDraft.scope, openDraft.values, openDraft.baseline)
      ? openDraft
      : null;
  const key = JSON.stringify([
    resume?.id,
    draft?.draftId,
    draft?.draftVersion,
    rows.map(({ layout }) => layout),
  ]);
  const [result, setResult] = useState<{
    key: string;
    document: CareerDocument;
    state: LayoutCheckState;
  } | null>(null);
  const running = useRef<AbortController | null>(null);
  // A changed selection, draft or Save makes the measured layout obsolete.
  useEffect(
    () => () => {
      running.current?.abort();
      running.current = null;
    },
    [key, document],
  );
  const state: LayoutCheckState =
    result?.key === key && result.document === document
      ? result.state
      : { kind: "idle" };

  const check = async () => {
    const { head } = controller.getSnapshot();
    if (!resume || !head || head.document !== document) return;
    running.current?.abort();
    const abort = new AbortController();
    running.current = abort;
    const publish = (state: LayoutCheckState) => {
      if (running.current === abort) setResult({ key, document, state });
    };
    const values = draft ? draft.values : resume.layout;
    const next = buildLayoutPatch(
      values,
      rows,
      document,
      resume,
      confirmations,
    );
    const content = prepareResumeReview(
      document,
      resume.id,
      head.revision,
    )?.content;
    if (!next || !content) {
      publish({
        kind: "failed",
        message:
          "The selected suggestions do not fit the current Layout draft. Check the draft for errors.",
      });
      return;
    }
    publish({ kind: "checking" });
    const source = {
      preview,
      owner: controller,
      head,
      content,
      signal: abort.signal,
    };
    try {
      const before = await measureLayout(
        source,
        resume,
        values as CareerResume["layout"],
      );
      const after = await measureLayout(source, resume, next);
      const split = new Set(splitSections(after));
      publish({
        kind: "ready",
        pages: after.spaceLeftMm.length,
        before: before.spaceLeftMm.length,
        split: content
          .filter(({ sectionId }) => split.has(sectionId))
          .map(({ heading }) => heading.printed),
      });
    } catch (error) {
      publish({
        kind: "failed",
        message:
          error instanceof ReviewPdfBlocked
            ? "The resume has PDF readiness issues. Fix them first."
            : "The page count could not be checked. Try again.",
      });
    }
  };

  return {
    state,
    check: resume && rows.length ? () => void check() : null,
  };
}
