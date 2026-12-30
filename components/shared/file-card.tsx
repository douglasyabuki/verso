"use client";

import { CircleCheck, FileJson, RotateCw, X } from "lucide-react";
import type { ReactNode } from "react";

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { fileSize } from "@/lib/file-size";

function CardAction({
  label,
  filename,
  onClick,
  children,
}: {
  label: string;
  filename: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <AttachmentAction
            type="button"
            size="icon-sm"
            aria-label={`${label} ${filename}`}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Show one chosen file and what is happening to it.
 * @param props File identity, state, status text or error, the input that regains focus, and the actions that currently apply.
 * @returns A card announcing its status. Dismissing it never undoes an import.
 * @example <FileCard file={file} state="processing" status="Reading…" inputId="backup" onCancel={cancel} />
 */
export function FileCard({
  file,
  state,
  status,
  error,
  inputId,
  onCancel,
  onRetry,
  onDismiss,
}: {
  file: Pick<File, "name" | "size">;
  state: "idle" | "processing" | "done" | "error";
  status?: ReactNode;
  error?: string;
  /** Input focused after an action, since the action may disappear. */
  inputId: string;
  onCancel?: () => void;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  const run = (action: () => void) => () => {
    action();
    document.getElementById(inputId)?.focus();
  };
  return (
    <Attachment state={state} className="w-full">
      <AttachmentMedia>
        <FileJson aria-hidden="true" />
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle title={file.name}>
          <bdi>{file.name}</bdi>
        </AttachmentTitle>
        <AttachmentDescription
          role="status"
          className="wrap-anywhere whitespace-normal group-data-[state=error]/attachment:text-muted-foreground"
        >
          {fileSize(file.size)}
          {status && <> · {status}</>}
        </AttachmentDescription>
        {error && (
          <p
            role="alert"
            className="mt-1 text-xs leading-normal wrap-anywhere whitespace-pre-wrap text-destructive"
          >
            {error}
          </p>
        )}
      </AttachmentContent>
      <AttachmentActions className="gap-1 pr-2">
        {state === "done" && (
          <CircleCheck
            aria-hidden="true"
            className="size-4 text-success-foreground"
          />
        )}
        {onRetry && (
          <CardAction label="Retry" filename={file.name} onClick={run(onRetry)}>
            <RotateCw aria-hidden="true" />
          </CardAction>
        )}
        {onCancel && (
          <CardAction
            label="Cancel"
            filename={file.name}
            onClick={run(onCancel)}
          >
            <X aria-hidden="true" />
          </CardAction>
        )}
        {onDismiss && (
          <CardAction
            label="Dismiss"
            filename={file.name}
            onClick={run(onDismiss)}
          >
            <X aria-hidden="true" />
          </CardAction>
        )}
      </AttachmentActions>
    </Attachment>
  );
}
