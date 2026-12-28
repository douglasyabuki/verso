import { useRef } from "react";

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
import type { CareerHead } from "@/stores/career/persistence";
import type { CareerDocument } from "@/types-and-constants/career";
import type {
  CollectionReview,
  IncomingVersion,
} from "@/types-and-constants/versions";

/** A reviewed replacement, import, or restore with the version IDs the review counted. */
export type WorkspaceReplacement = {
  head: CareerHead;
  collections: CollectionReview;
} & (
  | {
      kind: "replace" | "import";
      incoming: CareerDocument;
      /** Versions that move with the incoming workspace; absent for a workspace-only file. */
      versions?: IncomingVersion[];
      filename?: string;
    }
  | { kind: "restore"; previous: CareerHead }
);

const versionCount = (count: number) =>
  count === 0
    ? "No private versions"
    : `${count} private ${count === 1 ? "version" : "versions"}`;

const linkCount = (count: number) =>
  `${count} public version ${count === 1 ? "link" : "links"}`;

/** Explain which version shares stay live in the previous slot and which stop working.
 * @param review The open replacement or restore review.
 * @returns Account sharing notes, or nothing for a guest workspace.
 * @example <ShareNotes review={review} />
 */
function ShareNotes({ review }: { review: WorkspaceReplacement }) {
  const shares = review.collections.shares;
  const live = shares?.active.length ?? 0;
  const expiring =
    review.kind !== "restore" && review.collections.previous
      ? (shares?.previous.length ?? 0)
      : 0;
  // Guest reviews carry no share lists, and guests have no review links.
  if (!shares) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {expiring > 0 && (
        <p>
          {linkCount(expiring)} from the older workspace copy{" "}
          {expiring === 1 ? "stops" : "stop"} working when it is removed.
        </p>
      )}
      {live > 0 && (
        <p>
          {linkCount(live)} from the current workspace{" "}
          {live === 1 ? "stays" : "stay"} live while it is kept as the previous
          workspace. Stop sharing in Settings › Public PDFs.
        </p>
      )}
      <p>
        Active AI review links from the current workspace stop working. Reviews
        sent to connected AI apps and their suggestions are deleted.
      </p>
    </div>
  );
}

function WorkspaceSummary({
  title,
  document,
  filename,
  versions,
  importing = false,
}: {
  title: string;
  document: CareerDocument;
  filename?: string;
  versions: number;
  /** State the count as the versions this review imports. */
  importing?: boolean;
}) {
  const { sections, resumes } = document;
  return (
    <section className="min-w-0 rounded-lg border p-3">
      <h3 className="text-sm font-medium">{title}</h3>
      {filename && (
        <p className="mt-1 text-sm wrap-anywhere">
          <bdi>{filename}</bdi>
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        {sections.length} {sections.length === 1 ? "section" : "sections"} ·{" "}
        {resumes.length} {resumes.length === 1 ? "resume" : "resumes"}
        {!importing && ` · ${versionCount(versions).replace(/^No/, "no")}`}
      </p>
      {importing && (
        <p className="mt-1 text-sm">
          {versionCount(versions)} will be imported.
        </p>
      )}
      {resumes.length > 0 && (
        <ul className="mt-2 list-disc ps-4 text-sm wrap-anywhere">
          {resumes.map((resume) => (
            <li key={resume.id}>{resume.name || "Untitled resume"}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function WorkspaceReplacementDialog({
  review,
  saving,
  stale,
  error,
  progress,
  onConfirm,
  onClose,
}: {
  review: WorkspaceReplacement | null;
  saving: boolean;
  stale: boolean;
  error: string;
  /** Upload status while an account stages incoming versions. */
  progress?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const restoring = review?.kind === "restore";
  const outgoing = review?.collections.active.length ?? 0;
  const superseded = review?.collections.previous;
  const incoming = !review
    ? 0
    : review.kind === "restore"
      ? (superseded?.length ?? 0)
      : (review.versions?.length ?? 0);

  return (
    <Dialog
      open={Boolean(review)}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      {review && (
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto data-[size=default]:max-w-xl"
          initialFocus={cancel}
        >
          <DialogHeader>
            <DialogTitle>
              {restoring
                ? "Review workspace restore"
                : review.kind === "import"
                  ? "Review guest workspace import"
                  : "Review workspace replacement"}
            </DialogTitle>
            <DialogDescription>
              {restoring
                ? "The current saved workspace and its private versions will become the previous workspace."
                : "Confirming will replace your saved workspace. Verso will keep a copy of the workspace you have now, with its private versions."}{" "}
              Unsaved recovery drafts are kept separately.
            </DialogDescription>
          </DialogHeader>
          {review.kind === "import" && (
            <p className="text-sm">
              Nothing is merged. Your guest workspace and its private versions
              stay in this browser.
            </p>
          )}
          {!restoring && superseded && (
            <p className="text-sm">
              {superseded.length
                ? `This replaces the older workspace copy and permanently removes its ${versionCount(superseded.length)}.`
                : "This replaces the older workspace copy, which has no private versions."}
            </p>
          )}
          <ShareNotes review={review} />
          <div className="grid gap-3 sm:grid-cols-2">
            <WorkspaceSummary
              title="Current saved workspace"
              document={review.head.document}
              versions={outgoing}
            />
            <WorkspaceSummary
              title={restoring ? "Previous workspace" : "Incoming workspace"}
              filename={review.kind === "restore" ? undefined : review.filename}
              document={
                review.kind === "restore"
                  ? review.previous.document
                  : review.incoming
              }
              versions={incoming}
              importing={!restoring}
            />
          </div>
          {saving && progress && (
            <p role="status" className="text-sm text-muted-foreground">
              {progress}
            </p>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              ref={cancel}
              variant="outline"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button disabled={saving || stale} onClick={onConfirm}>
              {restoring ? "Restore workspace" : "Replace workspace"}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
