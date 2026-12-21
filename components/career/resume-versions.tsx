"use client";

import { cn } from "cn";
import { Globe, Lock } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { publicUrl } from "@/components/career/copy-link";
import { CreateVersion } from "@/components/career/create-version";
import {
  createVersionAction,
  versionQuickActions,
} from "@/components/career/quick-actions";
import {
  type ShareIntent,
  ShareVersion,
} from "@/components/career/share-version";
import {
  VersionPdfPreview,
  versionPreviewLifetime,
} from "@/components/career/version-pdf-preview";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { QuickActionsMenu } from "@/components/ui/quick-actions";
import { toast } from "@/components/ui/toast";
import type { Releases } from "@/hooks/releases/use-releases";
import { versionBlocker } from "@/lib/career/versions";
import { errorMessage } from "@/lib/error-message";
import { downloadFile, fileSlug } from "@/lib/output/files";
import type { CareerController, CareerState } from "@/stores/career/controller";
import type { LivePreview } from "@/stores/output/live-preview";
import type { CareerResume } from "@/types-and-constants/career";
import { RELEASE_ROUTES } from "@/types-and-constants/releases";
import type { VersionMetadata } from "@/types-and-constants/versions";

/** Narrow screens show a status badge as its icon alone, like the sidebar's Archived badge; the label stays available to assistive technology and on hover. */
const compactBadge = "max-sm:size-5 max-sm:p-0!";

/** Name a version by when it was captured, including seconds to tell close captures apart.
 * @param capturedAt ISO capture time.
 * @returns {string} Date and time in the browser's locale.
 * @example versionDate("2026-12-20T15:04:05.000Z") // "Dec 20, 2026, 3:04:05 PM" in UTC
 */
export function versionDate(capturedAt: string): string {
  return new Date(capturedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
}

/** Load the collection's versions while a view shows them, and again after replacement.
 * @param controller Version owner.
 * @param state Current controller state.
 * @param resumeId Resume whose versions are shown.
 * @returns Newest-first versions, or null until loaded, with any load error.
 * @example const { versions, error } = useVersionList(controller, state, resume.id)
 */
export function useVersionList(
  controller: CareerController,
  { head, durable, versions, versionsError }: CareerState,
  resumeId: string,
): { versions: VersionMetadata[] | null; error: string } {
  const lifetime = `${head?.workspaceId}/${head?.generation}/${durable}`;
  useEffect(() => {
    void controller.loadVersions();
  }, [controller, lifetime]);
  const owned = useMemo(
    () => versions?.filter((version) => version.resumeId === resumeId) ?? null,
    [resumeId, versions],
  );
  return { versions: owned, error: versionsError };
}

/** Overview rows: how many versions a resume has and when the latest was created.
 * @param props Version owner, its current state, and the resume.
 * @returns `dt`/`dd` pairs for the Overview summary list.
 * @example <dl><VersionSummary controller={controller} state={state} resumeId={resume.id} /></dl>
 */
export function VersionSummary({
  controller,
  state,
  resumeId,
}: {
  controller: CareerController;
  state: CareerState;
  resumeId: string;
}) {
  const { versions, error } = useVersionList(controller, state, resumeId);
  const latest = versions?.reduce<VersionMetadata | undefined>(
    (newest, version) =>
      !newest || version.capturedAt > newest.capturedAt ? version : newest,
    undefined,
  );
  const pending = versions ? null : error ? "Unavailable" : "Loading…";
  return (
    <>
      <dt>Versions</dt>
      <dd>{pending ?? versions?.length}</dd>
      <dt>Latest version</dt>
      <dd>
        {pending ??
          (latest ? (
            <time dateTime={latest.capturedAt}>
              {versionDate(latest.capturedAt)}
            </time>
          ) : (
            "None yet"
          ))}
      </dd>
    </>
  );
}

/** List one resume's versions with their sharing status and row actions.
 * @param props Controller with its current state, the saved resume, the preview coordinator and unsaved-changes guard for Create version, comparison navigation (with the older version, or with the current saved resume), and the account's release store (null for guests).
 * @returns The Versions view's list card.
 * @example <ResumeVersions controller={controller} state={state} resume={resume} preview={preview} guard={guard} compare={openComparison} releases={null} />
 */
export function ResumeVersions({
  controller,
  state,
  resume,
  preview,
  guard,
  compare,
  releases,
}: {
  controller: CareerController;
  state: CareerState;
  resume: CareerResume;
  preview: LivePreview;
  guard: (action: () => void) => void;
  compare: (version: VersionMetadata, current?: boolean) => void;
  releases: Releases | null;
}) {
  const { versions, error } = useVersionList(controller, state, resume.id);
  const reasonId = useId();
  const saved = state.head?.document;
  const blocker = useMemo(
    () => (saved ? versionBlocker(saved, resume.id) : null),
    [saved, resume.id],
  );
  const heading = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [returnTo, setReturnTo] = useState<string>();
  const [deleting, setDeleting] = useState<VersionMetadata | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [sharing, setSharing] = useState<ShareIntent | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{
    controller: CareerController;
    lifetime: string;
    version: VersionMetadata;
    open: boolean;
  } | null>(null);
  const lifetime = versionPreviewLifetime(state);
  const sameWorkspace =
    pdfPreview?.controller === controller && pdfPreview.lifetime === lifetime;
  if (pdfPreview?.open && !sameWorkspace)
    setPdfPreview({ ...pdfPreview, open: false });
  const shares = releases?.state.list?.shares;
  const shareOf = (version: VersionMetadata) =>
    shares?.find(
      (share) =>
        share.collectionId === version.collectionId &&
        share.versionId === version.versionId,
    );
  const rowAction = (versionId: string) =>
    Array.from(
      list.current?.querySelectorAll<HTMLElement>("[data-version-actions]") ??
        [],
    ).find((element) => element.dataset.versionActions === versionId) ??
    heading.current;
  const openShare = (version: VersionMetadata, stop: boolean) => {
    setReturnTo(version.versionId);
    setSharing({ version, stop });
  };
  const copyLink = async (version: VersionMetadata) => {
    const share = shareOf(version);
    if (!share) return;
    try {
      await navigator.clipboard.writeText(
        publicUrl(RELEASE_ROUTES.shared(share.token)),
      );
      toast.add({ type: "success", title: "Link copied" });
    } catch {
      toast.add({
        type: "error",
        title: "Link not copied",
        description:
          "Clipboard unavailable. Open Public link to copy it manually.",
      });
    }
  };
  const pdfFilename = (version: VersionMetadata) =>
    `${fileSlug(resume.name)}-${version.capturedAt.slice(0, 19).replace(/[T:]/g, "-")}.pdf`;
  const download = async (version: VersionMetadata) => {
    setDownloadError("");
    try {
      const pdf = await controller.versionPart(version, "pdf");
      downloadFile(
        new Uint8Array(await pdf.arrayBuffer()),
        pdfFilename(version),
        "application/pdf",
      );
    } catch (failure) {
      setDownloadError(errorMessage(failure));
    }
  };
  const confirm = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    setDeleteError("");
    const index =
      versions?.findIndex(
        ({ versionId }) => versionId === deleting.versionId,
      ) ?? -1;
    const next = versions?.[index + 1]?.versionId;
    try {
      await controller.deleteVersion(deleting);
      setReturnTo(next);
      setOpen(false);
    } catch (failure) {
      setDeleteError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  let body: ReactNode = null;
  if (!versions)
    body = !error && (
      <p role="status" className="text-sm text-muted-foreground">
        Loading versions…
      </p>
    );
  else if (!versions.length)
    body = (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No versions yet</EmptyTitle>
          <EmptyDescription>
            Create version keeps this resume’s saved content and PDF as they are
            now.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  else
    body = (
      <ul ref={list} aria-label="Versions" className="flex flex-col divide-y">
        {versions.map((version) => {
          const date = versionDate(version.capturedAt);
          const share = shareOf(version);
          const shared = Boolean(share);
          return (
            <li
              key={version.versionId}
              data-quick-actions-row
              className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                <time
                  dateTime={version.capturedAt}
                  className="text-sm font-medium tabular-nums"
                >
                  {date}
                </time>
                {shared ? (
                  <Badge
                    variant="outline"
                    title="Shared"
                    className={cn(
                      compactBadge,
                      "cursor-pointer outline-none hover:bg-muted",
                    )}
                    render={
                      <button
                        type="button"
                        aria-label={`Shared: public link for version from ${date}`}
                        onClick={() => openShare(version, false)}
                      />
                    }
                  >
                    <Globe aria-hidden="true" data-icon="inline-start" />
                    <span className="max-sm:sr-only">Shared</span>
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    title="Private"
                    className={compactBadge}
                  >
                    <Lock aria-hidden="true" data-icon="inline-start" />
                    <span className="max-sm:sr-only">Private</span>
                  </Badge>
                )}
                {typeof share?.viewCount === "number" && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {share.viewCount.toLocaleString()}{" "}
                    {share.viewCount === 1 ? "view" : "views"}
                  </span>
                )}
              </div>
              <QuickActionsMenu
                actions={versionQuickActions(
                  versions.length,
                  state.saving,
                  {
                    compare: () => compare(version),
                    compareCurrent: () => compare(version, true),
                    preview: () =>
                      setPdfPreview({
                        controller,
                        lifetime,
                        version,
                        open: true,
                      }),
                    download: () => void download(version),
                    delete: () => {
                      setReturnTo(version.versionId);
                      setDeleteError("");
                      setDeleting(version);
                      setOpen(true);
                    },
                  },
                  releases
                    ? {
                        shared,
                        open: () => openShare(version, false),
                        copy: () => void copyLink(version),
                        stop: () => openShare(version, true),
                      }
                    : undefined,
                )}
                trigger={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0"
                    data-version-actions={version.versionId}
                    aria-label={`Actions for version from ${date}`}
                  />
                }
              />
            </li>
          );
        })}
      </ul>
    );
  return (
    <Card>
      <CardHeader variant="bar">
        <CardTitle
          ref={heading}
          tabIndex={-1}
          size="section"
          role="heading"
          aria-level={2}
        >
          Versions
        </CardTitle>
        <CardDescription>
          Private copies of this resume’s content and PDF. Later edits do not
          change them.
          {blocker && (
            <span id={reasonId} className="mt-1 block">
              {blocker}
            </span>
          )}
        </CardDescription>
        <CardAction>
          <CreateVersion
            key={`${state.head?.workspaceId}/${state.head?.generation}`}
            controller={controller}
            preview={preview}
            resumeId={resume.id}
            guard={guard}
            action={createVersionAction(state.saving, blocker)}
            reasonId={reasonId}
          />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && (
          <Alert variant="destructive">
            <AlertTitle>Versions could not be loaded</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {error}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void controller.loadVersions()}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {downloadError && (
          <Alert variant="destructive">
            <AlertTitle>PDF could not be downloaded</AlertTitle>
            <AlertDescription>{downloadError}</AlertDescription>
          </Alert>
        )}
        {body}
      </CardContent>
      <AlertDialog
        open={open}
        onOpenChange={(value) => {
          if (!value && !busy) setOpen(false);
        }}
      >
        <AlertDialogContent
          className="max-h-[90dvh] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg"
          finalFocus={() => (returnTo ? rowAction(returnTo) : heading.current)}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete version?</AlertDialogTitle>
            <AlertDialogDescription>
              The version of {resume.name || "Untitled resume"} from{" "}
              {deleting && versionDate(deleting.capturedAt)} and its PDF will be
              permanently deleted.
              {deleting &&
                shareOf(deleting) &&
                " Its public link stops working."}{" "}
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm">
              {deleteError}
            </p>
          )}
          <AlertDialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? "Deleting…" : "Delete version"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {pdfPreview && (
        <VersionPdfPreview
          controller={controller}
          lifetime={lifetime}
          version={pdfPreview.version}
          date={versionDate(pdfPreview.version.capturedAt)}
          resumeName={resume.name}
          fileName={pdfFilename(pdfPreview.version)}
          open={pdfPreview.open && sameWorkspace}
          missing={
            versions !== null &&
            !versions.some(
              ({ collectionId, versionId }) =>
                collectionId === pdfPreview.version.collectionId &&
                versionId === pdfPreview.version.versionId,
            )
          }
          onClose={() => setPdfPreview({ ...pdfPreview, open: false })}
          finalFocus={() =>
            sameWorkspace
              ? rowAction(pdfPreview.version.versionId)
              : heading.current
          }
        />
      )}
      {releases && (
        <ShareVersion
          releases={releases}
          controller={controller}
          intent={sharing}
          resumeName={resume.name}
          onClose={() => setSharing(null)}
          finalFocus={() => (returnTo ? rowAction(returnTo) : heading.current)}
        />
      )}
    </Card>
  );
}
