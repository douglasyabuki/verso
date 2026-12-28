"use client";

import { useRef, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  CareerController,
  ResumeReviewState,
} from "@/stores/career/controller";

const copy = {
  delete: {
    title: "Delete resume?",
    action: "Delete resume",
    inverse: "Undo",
  },
  undo: {
    title: "Undo resume creation?",
    action: "Undo creation",
    inverse: "Redo",
  },
  redo: {
    title: "Redo resume deletion?",
    action: "Delete resume",
    inverse: "Undo",
  },
} as const;

/** Explain what the opposite history command can restore.
 * @param review Loaded review.
 * @returns {string} Sentence shown before confirmation.
 * @example inverseRule(review)
 */
function inverseRule({ mode, review }: ResumeReviewState): string {
  const { inverse } = copy[mode];
  if (review?.impact.undo)
    return `${inverse} restores the resume and its private versions. Revoked URLs stay revoked. Sharing again creates a fresh URL.`;
  return mode === "undo"
    ? "Its private versions are too large to keep in history. Redo restores the resume only, and its versions are permanently deleted."
    : "This resume and its private versions are too large to keep in history, so this deletion cannot be undone.";
}

/** Confirm a resume deletion against the exact versions and public URLs it removes.
 * @param props Open review, or null, and the controller that owns it.
 * @returns The impact dialog for Delete, Undo creation, and Redo.
 * @example <DeleteResume review={state.resumeReview} controller={controller} />
 */
export function DeleteResume({
  review: open,
  controller,
  account = false,
}: {
  review: ResumeReviewState | null;
  controller: CareerController;
  /** Whether this workspace can have review links. */
  account?: boolean;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  // Keep the closing dialog's text while it animates out.
  const [shown, setShown] = useState(open);
  if (open && open !== shown) setShown(open);
  const state = open ?? shown;
  if (!state) return null;
  const { mode, name, review, status, message } = state;
  const { title, action } = copy[mode];
  const impact = review?.impact;
  const busy = status === "committing";
  const counts = impact && [
    ["Private versions", impact.versions.length],
    ["Version share URLs", impact.shares.length],
    ["Legacy latest PDF URLs", impact.latest.length],
    ["Legacy pinned PDF URLs", impact.pinned.length],
  ];
  return (
    <Dialog
      open={Boolean(open)}
      onOpenChange={(value) => {
        if (!value && !busy) void controller.closeResumeReview();
      }}
    >
      <DialogContent
        initialFocus={cancel}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {name || "Untitled resume"} will be deleted with the records below.
            Shared career content and recoverable drafts are retained.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-4 text-sm">
          {message && (
            <Alert variant={review ? "default" : "destructive"}>
              <AlertDescription role="alert">{message}</AlertDescription>
            </Alert>
          )}
          {counts ? (
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2">
              {counts.map(([label, count]) => (
                <div key={label} className="contents">
                  <dt className="wrap-anywhere text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="text-end font-medium tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
          ) : (
            status === "loading" && (
              <div role="status" className="flex flex-col gap-2">
                <span className="text-muted-foreground">
                  Checking versions and public URLs…
                </span>
                <Skeleton
                  aria-hidden="true"
                  className="h-5 w-full motion-reduce:animate-none"
                />
              </div>
            )
          )}
          {account && impact && (
            <p>
              Active AI review links for this resume stop working. Reviews of it
              sent to connected AI apps are deleted with their suggestions. Undo
              does not restore them.
            </p>
          )}
          {!!impact?.kept.length && (
            <p>
              {impact.kept.length === 1
                ? "1 legacy public link stays live because not every PDF it serves is verified to belong to this resume. You can revoke it in Settings › Public PDFs."
                : `${impact.kept.length} legacy public links stay live because not every PDF they serve is verified to belong to this resume. You can revoke them in Settings › Public PDFs.`}
            </p>
          )}
          {impact && <p>{inverseRule(state)}</p>}
        </div>
        <DialogFooter>
          <Button
            ref={cancel}
            variant="outline"
            disabled={busy}
            onClick={() => void controller.closeResumeReview()}
          >
            Cancel
          </Button>
          {!review && status === "ready" ? (
            <Button
              variant="outline"
              onClick={() => void controller.retryResumeReview()}
            >
              Check again
            </Button>
          ) : (
            <Button
              variant="destructive"
              disabled={busy || !review}
              onClick={() => void controller.confirmResumeDeletion()}
            >
              {busy
                ? "Deleting…"
                : status === "unconfirmed"
                  ? "Retry deletion"
                  : action}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
