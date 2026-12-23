"use client";

import { Globe, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { CopyLinkButton, publicUrl } from "@/components/career/copy-link";
import { versionDate, versionTitle } from "@/components/career/resume-versions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Releases } from "@/hooks/releases/use-releases";
import { errorMessage } from "@/lib/error-message";
import { fileSize } from "@/lib/file-size";
import type { CareerController } from "@/stores/career/controller";
import { ReleaseError } from "@/stores/releases/release-store";
import {
  RELEASE_ROUTES,
  VERSION_SHARE_LIMIT,
} from "@/types-and-constants/releases";
import type { VersionListItem } from "@/types-and-constants/versions";

/** What the share dialog shows for one version. */
export type ShareIntent = {
  version: VersionListItem;
  /** Open on the Stop sharing confirmation. */
  stop: boolean;
};

/** Review, share, copy, or stop sharing one version's stored PDF.
 * @param props Release store, version owner, the version and resume name, and focus return.
 * @returns The dialog; closed while `intent` is null.
 * @example <ShareVersion releases={releases} controller={controller} intent={intent} resumeName="Application" onClose={close} finalFocus={focus} />
 */
export function ShareVersion({
  releases,
  controller,
  intent,
  resumeName,
  onClose,
  finalFocus,
}: {
  releases: Releases;
  controller: CareerController;
  intent: ShareIntent | null;
  resumeName: string;
  onClose: () => void;
  finalFocus: () => HTMLElement | null;
}) {
  // Keep the closing dialog's content while it animates out.
  const [shown, setShown] = useState(intent);
  if (intent && intent !== shown) setShown(intent);
  const [confirmStop, setConfirmStop] = useState(false);
  const [lastIntent, setLastIntent] = useState(intent);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"share" | "stop" | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  if (intent !== lastIntent) {
    setLastIntent(intent);
    if (intent) {
      setConfirmStop(intent.stop);
      setError("");
    }
  }
  const version = (intent ?? shown)?.version;
  const { store, state } = releases;
  const share = state.list?.shares.find(
    (item) =>
      item.collectionId === version?.collectionId &&
      item.versionId === version?.versionId,
  );
  const sharing = Boolean(intent && !share);
  useEffect(() => {
    if (!sharing || !version) return;
    let url: string | null = null;
    let current = true;
    void controller.versionPart(version, "pdf").then(
      (pdf) => {
        if (!current) return;
        url = URL.createObjectURL(pdf as Blob);
        setPdfUrl(url);
      },
      () => {},
    );
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
      setPdfUrl(null);
    };
  }, [controller, sharing, version]);
  if (!version) return null;
  const busy = pending !== null;
  const unconfirmed = !share && store.unconfirmed(version);
  const full = !share && (state.list?.usage.shares ?? 0) >= VERSION_SHARE_LIMIT;
  const close = () => {
    if (!busy) onClose();
  };
  const run = async (kind: "share" | "stop", work: () => Promise<unknown>) => {
    setPending(kind);
    setError("");
    try {
      await work();
      if (kind === "stop") onClose();
    } catch (failure) {
      setError(
        failure instanceof ReleaseError && failure.code === "offline"
          ? ""
          : errorMessage(failure),
      );
    } finally {
      setPending(null);
    }
  };
  const date = versionDate(version.capturedAt);
  const url = share && publicUrl(RELEASE_ROUTES.shared(share.token));
  let title = "Share this version";
  let description =
    "Review the PDF before sharing it. Anyone with the link will be able to open it.";
  if (share && confirmStop) {
    title = "Stop sharing this version?";
    description =
      "The public link stops working for good. The version stays private in this workspace, and sharing it again creates a new link.";
  } else if (share) {
    title = "Public link";
    description =
      "Anyone with this link can open this version’s PDF. Later edits never change it.";
  }
  return (
    <Dialog
      open={Boolean(intent)}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-4 text-sm">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Resume</dt>
            <dd className="wrap-anywhere">{resumeName || "Untitled resume"}</dd>
            <dt className="text-muted-foreground">Version</dt>
            <dd className="wrap-anywhere">{versionTitle(version)}</dd>
            <dt className="text-muted-foreground">Captured</dt>
            <dd>
              <time dateTime={version.capturedAt}>{date}</time>
            </dd>
            <dt className="text-muted-foreground">PDF</dt>
            <dd>{fileSize(version.pdfBytes)}</dd>
          </dl>
          {share && url && !confirmStop && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border p-2 ps-3">
              <a
                className="min-w-0 flex-1 break-all underline"
                href={RELEASE_ROUTES.shared(share.token)}
                target="_blank"
                rel="noreferrer"
              >
                {url}
              </a>
              <CopyLinkButton url={url} label="Copy link" />
            </div>
          )}
          {!share && (
            <>
              {pdfUrl && (
                <a
                  className="w-fit underline"
                  href={pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open the PDF being shared
                </a>
              )}
              <Alert>
                <AlertTitle>Anyone with the link can open this PDF</AlertTitle>
                <AlertDescription>
                  The link serves this version’s original PDF as resume.pdf. The
                  PDF includes your name and this resume’s name in its metadata.
                  The version’s title, notes and date and your other versions
                  stay private. You can stop sharing from the version’s menu or
                  in Settings › Public PDFs.
                </AlertDescription>
              </Alert>
              <p className="text-muted-foreground">
                {state.list?.usage.shares ?? 0} of {VERSION_SHARE_LIMIT} version
                links in use.
                {full && " Stop sharing another version to share this one."}
              </p>
            </>
          )}
          {(unconfirmed || error) && !busy && (
            <Alert variant="destructive">
              <AlertTitle>
                {unconfirmed ? "Sharing unconfirmed" : "Sharing failed"}
              </AlertTitle>
              <AlertDescription>
                {unconfirmed
                  ? "The server did not confirm this link. Retry checks the same request."
                  : error}
              </AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          {share && confirmStop ? (
            <>
              <Button variant="outline" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                aria-busy={pending === "stop"}
                onClick={() =>
                  void run("stop", () => store.revokeShare(share.id))
                }
              >
                {pending === "stop" ? "Stopping…" : "Stop sharing"}
              </Button>
            </>
          ) : share && url ? (
            <>
              <Button
                variant="destructive"
                onClick={() => setConfirmStop(true)}
              >
                Stop sharing
              </Button>
              <Button onClick={close}>Done</Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={close}>
                {unconfirmed ? "Close" : "Cancel"}
              </Button>
              <Button
                disabled={busy || (full && !unconfirmed)}
                aria-busy={pending === "share"}
                onClick={() =>
                  void run("share", async () => {
                    const { shareId } = await store.share(version);
                    if (!shareId)
                      throw new Error(
                        "The link this request created was revoked since. Share again to create a new link.",
                      );
                  })
                }
              >
                {pending === "share" ? (
                  <LoaderCircle
                    aria-hidden="true"
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : (
                  <Globe aria-hidden="true" data-icon="inline-start" />
                )}
                {pending === "share"
                  ? "Sharing…"
                  : unconfirmed
                    ? "Retry share"
                    : "Share PDF"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
