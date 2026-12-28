"use client";

import { useRef } from "react";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type {
  DeleteImpact,
  RecordDeleteAttempt,
} from "@/lib/career/record-deletion";

export function DeleteCareerRecord({
  label,
  impact,
  attempt,
  pending,
  busy,
  notice,
  account = false,
  onCancel,
  onArchive,
  onDelete,
  onResolve,
}: {
  label: string;
  impact?: DeleteImpact;
  attempt?: RecordDeleteAttempt;
  pending: boolean;
  busy: boolean;
  notice: string;
  /** Whether this workspace can have review links. */
  account?: boolean;
  onCancel: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onResolve: (action: "check" | "retry" | "retire") => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <AlertDialogContent
        initialFocus={cancel}
        className="max-h-[90dvh] max-w-[calc(100%-2rem)] sm:max-w-lg"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pending ? "Confirm deletion status" : `Delete ${label}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {pending
              ? "Check the saved workspace before sending another deletion."
              : impact?.name}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto text-sm">
          {notice && <p role="status">{notice}</p>}
          {!pending && impact && (
            <>
              {attempt?.request.target.kind === "section" && (
                <p>
                  {impact.activeEntries} active · {impact.archivedEntries}{" "}
                  archived entries will be deleted.
                </p>
              )}
              {impact.resumes.length ? (
                <ul className="flex flex-col gap-2">
                  {impact.resumes.map((resume) => (
                    <li key={resume.id}>
                      <p className="font-medium">
                        {resume.name || "Untitled resume"}
                      </p>
                      <ul className="ms-4 list-disc text-muted-foreground">
                        {resume.output && <li>Resolved output changes</li>}
                        {resume.readiness && <li>PDF readiness changes</li>}
                        {!!resume.settings.length && (
                          <li>
                            Saved settings removed from{" "}
                            {resume.settings.join(", ")}
                          </li>
                        )}
                      </ul>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No editable resumes are affected.</p>
              )}
              {!!impact.attachments.length && (
                <div>
                  <p className="font-medium">Language attachments removed</p>
                  <ul className="ms-4 list-disc text-muted-foreground">
                    {impact.attachments.map((item) => (
                      <li key={item.id}>
                        {item.language} · {item.certification}
                        {item.detached ? " (detached)" : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {account && (
                <p>
                  Active AI review links that include this {label} stop working.
                  Reviews sent to connected AI apps that include it are deleted
                  with their suggestions. Undo does not restore them.
                </p>
              )}
              {attempt && !attempt.request.undo && (
                <p role="status">
                  The Undo request exceeds the history or request limits. This
                  deletion cannot be undone.
                </p>
              )}
            </>
          )}
        </div>
        <AlertDialogFooter>
          <Button
            ref={cancel}
            variant="outline"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </Button>
          {pending ? (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => onResolve("check")}
              >
                Check status
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => onResolve("retire")}
              >
                Keep {label}
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => onResolve("retry")}
              >
                Retry deletion
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                disabled={busy || !impact}
                onClick={onArchive}
              >
                {impact?.archived ? "Keep archived" : `Archive ${label}`}
              </Button>
              <Button
                variant="destructive"
                disabled={busy || !attempt}
                onClick={onDelete}
              >
                {attempt?.request.undo === false
                  ? "Delete without Undo"
                  : `Delete ${label}`}
              </Button>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
