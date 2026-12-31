"use client";

import { ChevronDown, Download } from "lucide-react";
import { type ReactNode, useId } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function BackupOption({
  label,
  description,
  reason,
  disabled,
  onSelect,
}: {
  label: string;
  description: string;
  /** ID of the visible text that explains why the option is disabled. */
  reason?: string;
  disabled?: boolean;
  onSelect: () => void;
}) {
  const id = useId();
  return (
    <DropdownMenuItem
      disabled={disabled}
      aria-labelledby={`${id}-label`}
      aria-describedby={[`${id}-description`, reason].filter(Boolean).join(" ")}
      className="flex-col items-start gap-0.5"
      onClick={onSelect}
    >
      <span id={`${id}-label`}>{label}</span>
      <span
        id={`${id}-description`}
        className="max-w-full truncate text-xs text-muted-foreground"
      >
        {description}
      </span>
    </DropdownMenuItem>
  );
}

/** Group the workspace backup download menu, the import action, and their feedback.
 * @param props Export actions, the versions-backup state, the import dropzone, and section feedback.
 * @returns A Backups subsection: the download menu above a full-width import.
 * @example <WorkspaceBackups exportWorkspace={a} exportBackup={b} importControl={dropzone} feedback={status} />
 */
export function WorkspaceBackups({
  exportWorkspace,
  exportBackup,
  pending,
  unavailableReason,
  importControl,
  feedback,
}: {
  exportWorkspace: () => void;
  exportBackup: () => void;
  /** A backup with private versions is being prepared. */
  pending: boolean;
  /** Why private versions cannot be included; absent when they can. */
  unavailableReason?: string;
  importControl: ReactNode;
  feedback: ReactNode;
}) {
  const id = useId();
  const reasonId = `${id}-reason`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h4 id={id} className="text-sm font-medium">
          Backups
        </h4>
        <p className="text-sm text-muted-foreground">
          Download a copy, or import one to replace this workspace after a
          review.
        </p>
      </div>
      <div className="flex flex-col items-stretch sm:items-start">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                variant="outline"
                className="w-full justify-start sm:w-auto"
              />
            }
          >
            <Download data-icon="inline-start" aria-hidden="true" />
            Download backup
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-(--anchor-width)">
            <DropdownMenuGroup>
              <BackupOption
                label="Workspace only"
                description="Saved career details, resumes, and workspace settings."
                onSelect={exportWorkspace}
              />
              <BackupOption
                label="Workspace + private versions"
                description="Also includes private resume versions and their PDFs."
                disabled={pending || Boolean(unavailableReason)}
                reason={unavailableReason ? reasonId : undefined}
                onSelect={exportBackup}
              />
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {unavailableReason && (
        <p id={reasonId} className="text-sm text-muted-foreground">
          {unavailableReason}
        </p>
      )}
      {importControl}
      {feedback}
    </section>
  );
}
