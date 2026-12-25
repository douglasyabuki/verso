"use client";

import { cn } from "cn";
import {
  Download,
  FilePen,
  FileText,
  Hand,
  MoreHorizontal,
  Radio,
  RefreshCw,
} from "lucide-react";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";

import { ResumeReadiness } from "@/components/career/resume-readiness";
import PdfPreview from "@/components/output/lazy-pdf-preview";
import { PdfPreviewPlaceholder } from "@/components/output/pdf-preview-placeholder";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { InfoHint } from "@/components/ui/info-hint";
import {
  type QuickAction,
  QuickActionItems,
} from "@/components/ui/quick-actions";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { useLivePreview } from "@/hooks/output/use-live-preview";
import type { PdfViewPosition } from "@/hooks/output/use-pdf-document";
import type { CareerHead } from "@/stores/career/persistence";
import type { LivePreview, ResumePreview } from "@/stores/output/live-preview";
import type {
  CareerResume,
  ResumeOutputTarget,
} from "@/types-and-constants/career";

const DRAFT_FILE_NAME = "verso-unsaved-draft.pdf";

type ReadingPosition = { identity: string; ref: { current: PdfViewPosition } };

/** The Live preview preference as the preview header presents and changes it. */
export type LivePreviewControl = {
  /** The browser preference: drafts update as edited, saved output after each Save. */
  enabled: boolean;
  /** The destination edits a draft that the preview can show (Layout, Wording, Content & order). */
  editor: boolean;
  change: (next: boolean) => void;
  /** Latest preference persistence message from the workspace owner. */
  status: string;
  retry: () => void;
};

/** Describe whether this view updates on its own.
 * @param control The preference and the destination kind.
 * @returns The mode label and its explanation.
 * @example previewMode({ enabled: true, editor: true, ... })
 */
function previewMode(control: LivePreviewControl) {
  if (control.enabled)
    return {
      live: true,
      hint: control.editor
        ? "Updates as you edit and after each Save."
        : "Updates after each Save.",
    };
  return {
    live: false,
    hint: "Use Update preview to see changes. Turn on Live preview in PDF preview options.",
  };
}

/** Explain why the draft PDF cannot be downloaded. Eligibility itself comes only
 * from the coordinator's `verifiedDraft`.
 * @param state Preview snapshot without a verified draft.
 * @param control The preference and the destination kind.
 * @returns A short reason naming the next step.
 * @example draftDownloadHint(state, livePreview) // "PDF is updating"
 */
function draftDownloadHint(
  state: ReturnType<LivePreview["getSnapshot"]>,
  control: LivePreviewControl,
) {
  if (!control.editor) return "Open Wording, Layout, or Content & order";
  if (!state.draft) return "No unsaved changes";
  if (state.phase === "paused") return "Resolve the save conflict first";
  if (state.phase === "blocked") return "Resolve Issues first";
  if (state.phase === "failed") return "Out of date. Choose Retry";
  if (state.phase === "pending" && !control.enabled)
    return "Choose Update preview";
  return "PDF is updating";
}

/** Save a PDF that is already in memory under a filename. */
function saveFile(url: string, fileName: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

/** Label next to the preview title saying whether this view updates on its own.
 * @param props The Live preview control.
 * @returns A Live or Manual badge with an explanation.
 * @example <PreviewMode control={control} />
 */
export function PreviewMode({ control }: { control: LivePreviewControl }) {
  const mode = previewMode(control);
  return (
    <span className="flex items-center gap-1">
      <Badge variant={mode.live ? "success" : "outline"}>
        {mode.live ? (
          <Radio aria-hidden="true" data-icon="inline-start" />
        ) : (
          <Hand aria-hidden="true" data-icon="inline-start" />
        )}
        {mode.live ? "Live" : "Manual"}
      </Badge>
      <InfoHint label="Preview updates" size="sm">
        {mode.hint}
      </InfoHint>
    </span>
  );
}

/** Disclose a preference that could not be stored, with the owner's retry.
 * @param props The Live preview control carrying status and retry.
 * @returns Failure status with retry, the outcome after a retry, or nothing.
 * @example <PreferenceStatus control={control} />
 */
function PreferenceStatus({ control }: { control: LivePreviewControl }) {
  const [retried, setRetried] = useState(false);
  const failed =
    control.status.includes("tab only") ||
    control.status.includes("could not be loaded");
  if (!failed && !(retried && control.status)) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
    >
      <p className="wrap-anywhere">{control.status}</p>
      {failed && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setRetried(true);
            control.retry();
          }}
        >
          Retry saving preferences
        </Button>
      )}
    </div>
  );
}

/** Render a workspace's saved and draft lanes, including its staged viewer. */
export function LiveOutput({
  preview,
  head,
  resume,
  visible,
  showSelector,
  onIssue,
  reading,
  livePreview,
}: {
  preview: ReturnType<typeof useLivePreview>;
  head: CareerHead;
  resume: CareerResume;
  visible: boolean;
  showSelector: boolean;
  onIssue: (target: ResumeOutputTarget) => void;
  reading: ReadingPosition;
  livePreview: LivePreviewControl;
}) {
  const { coordinator } = preview;
  const state = useSyncExternalStore(
    coordinator.subscribe,
    coordinator.getSnapshot,
    coordinator.getSnapshot,
  );
  const position = reading.ref;
  useLayoutEffect(() => {
    const update = () => coordinator.setVisible(visible && !document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      coordinator.setVisible(false);
    };
  }, [coordinator, visible]);
  const download = () =>
    coordinator.requestSaved("download", (saved) =>
      saveFile(saved.url, saved.fileName),
    );
  const downloadActions: QuickAction[] = [
    {
      key: "download-draft",
      label: "Download draft PDF",
      icon: FilePen,
      disabled: !state.verifiedDraft,
      hint: draftDownloadHint(state, livePreview),
      onSelect: () => {
        // An edit can land between this render and the click.
        const draft = coordinator.getSnapshot().verifiedDraft;
        if (draft) saveFile(draft.url, DRAFT_FILE_NAME);
      },
    },
    {
      key: "download",
      label: "Download saved PDF",
      icon: Download,
      onSelect: download,
    },
  ];
  const stage = (output: ResumePreview | null) =>
    output
      ? {
          source: {
            key: output.key,
            url: output.url,
            fileName:
              output.kind === "saved" ? output.fileName : DRAFT_FILE_NAME,
          },
          targetPages: output.targetPages,
          keepOverflow: output.keepOverflow,
          onRendered: (next: PdfViewPosition) => {
            if (coordinator.promote(output)) position.current = next;
          },
          onFailure: (message: string) =>
            coordinator.viewerFailed(output, message),
        }
      : null;
  const { displayed, candidate, phase } = state;
  const updating = phase === "updating";
  const waiting = phase === "pending" || updating;
  const current = phase === "idle";
  const status =
    phase === "paused"
      ? "Draft preview paused · Resolve save conflict"
      : phase === "failed"
        ? "Couldn’t update preview"
        : phase === "blocked"
          ? state.draft
            ? "Draft preview blocked"
            : "Saved PDF blocked"
          : phase === "pending"
            ? state.draft
              ? "Draft changes pending"
              : previewMode(livePreview).live
                ? "Saved PDF updating"
                : "Saved changes pending"
            : current && state.matchesSaved
              ? "Draft matches saved PDF"
              : "";
  // A failed or blocked refresh keeps the last readable PDF, marked out of date.
  const outdated = phase === "failed" || phase === "blocked";
  const identity =
    displayed?.kind === "draft"
      ? "Draft PDF · Unsaved"
      : displayed
        ? `Saved PDF · Revision ${displayed.revision}`
        : "";
  const version = !displayed
    ? ""
    : outdated
      ? `Out of date · ${identity}`
      : current
        ? identity
        : displayed.kind === "draft"
          ? "Showing previous draft"
          : `Showing saved PDF · Revision ${displayed.revision}`;
  const failure = state.savedFailure ?? state.failure;
  return (
    <section
      className="flex h-full min-h-0 flex-1 flex-col"
      aria-label="Resume PDF output"
    >
      <div className="flex shrink-0 flex-col gap-2 border-b p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium">PDF preview</h2>
            <PreviewMode control={livePreview} />
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={phase === "paused" || updating}
              focusableWhenDisabled
              aria-busy={updating}
              className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
              onClick={preview.commands.update}
            >
              <RefreshCw
                aria-hidden="true"
                data-icon="inline-start"
                className={cn(
                  "motion-safe:group-hover/button:animate-spin",
                  updating && "motion-safe:animate-spin",
                )}
              />
              {updating ? "Updating…" : "Update preview"}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="PDF preview options"
                    aria-busy={state.actions.length > 0}
                  />
                }
              >
                <MoreHorizontal aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuGroup>
                  <DropdownMenuCheckboxItem
                    checked={livePreview.enabled}
                    onCheckedChange={(checked) => livePreview.change(checked)}
                  >
                    <Radio aria-hidden="true" />
                    Live preview
                  </DropdownMenuCheckboxItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <QuickActionItems actions={downloadActions} />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <PreferenceStatus control={livePreview} />
        <p role="status" className="text-xs text-muted-foreground">
          {[
            version,
            status,
            state.actions.length ? "Preparing saved PDF…" : "",
            state.savedFailure ? "Couldn’t prepare saved PDF" : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {state.directDownload && (
          // Without a current saved PDF there is no `href`, so nothing stale downloads.
          <a
            className="w-fit text-xs underline aria-disabled:no-underline aria-disabled:opacity-50"
            href={state.saved?.url}
            download={state.saved?.fileName}
            role={state.saved ? undefined : "link"}
            aria-disabled={state.saved ? undefined : true}
          >
            Download saved PDF directly
          </a>
        )}
        {failure && (
          <Alert variant="destructive">
            <AlertTitle>
              {state.savedFailure ? "Saved PDF error" : "Preview error"}
            </AlertTitle>
            <AlertDescription>
              <p className="wrap-anywhere">{failure.message}</p>
              <Button
                variant="outline"
                size="sm"
                className="justify-self-start"
                disabled={waiting || phase === "paused"}
                onClick={preview.commands.update}
              >
                <RefreshCw aria-hidden="true" data-icon="inline-start" />
                Retry
              </Button>
              {failure.log && (
                <details>
                  <summary>Technical details</summary>
                  <pre className="max-h-40 overflow-auto text-xs whitespace-pre-wrap">
                    {failure.log}
                  </pre>
                </details>
              )}
            </AlertDescription>
          </Alert>
        )}
        {showSelector && (
          <Field>
            <FieldLabel htmlFor="existing-resume">Existing resume</FieldLabel>
            <Select
              value={resume.id}
              items={head.document.resumes.map((item) => ({
                value: item.id,
                label: item.name || "Untitled resume",
              }))}
              onValueChange={(id) => {
                if (id) preview.selectResume(id);
              }}
            >
              <SelectTrigger id="existing-resume">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {head.document.resumes.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      <FileText aria-hidden="true" />
                      {item.name || "Untitled resume"} ({item.language})
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>
      {visible && (displayed || candidate) ? (
        <PdfPreview
          key={reading.identity}
          staging={{
            displayed: stage(displayed),
            candidate: stage(candidate),
            position,
          }}
          savedAction={download}
        />
      ) : (
        <PdfPreviewPlaceholder
          busy={waiting}
          announce={false}
          title={
            waiting
              ? "Updating preview…"
              : phase === "blocked"
                ? "A few details need attention"
                : undefined
          }
          description={
            phase === "blocked"
              ? "Open Issues to find the fields that need attention."
              : undefined
          }
        />
      )}
      <ResumeReadiness
        document={head.document}
        resume={resume}
        issues={state.issues}
        draft={state.draft}
        pending={waiting}
        onIssue={onIssue}
      />
    </section>
  );
}
