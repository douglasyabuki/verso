"use client";

import { Ban } from "lucide-react";
import { useState } from "react";

import { CopyLinkButton, publicUrl } from "@/components/career/copy-link";
import { versionDate } from "@/components/career/resume-versions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { Releases } from "@/hooks/releases/use-releases";
import { fileSize } from "@/lib/file-size";
import type { AccountSession } from "@/stores/account/session";
import type { CareerResume } from "@/types-and-constants/career";
import {
  type LegacyProvenance,
  type PublicLinkSummary,
  RELEASE_LIMITS,
  RELEASE_ROUTES,
  type ReleaseSummary,
  VERSION_SHARE_LIMIT,
  type VersionShareSummary,
} from "@/types-and-constants/releases";

type Confirmation =
  | { kind: "stop-sharing"; share: VersionShareSummary; name: string }
  | { kind: "delete"; release: ReleaseSummary }
  | { kind: "revoke-link"; link: PublicLinkSummary; name: string };

/** Settings label and explanation for where a legacy link's PDFs come from. */
const PROVENANCE: Record<LegacyProvenance, { label: string; note?: string }> = {
  current: { label: "Current workspace" },
  previous: {
    label: "Previous workspace",
    note: "Its PDFs come from the previous workspace, so deleting a resume in the current workspace leaves this link live.",
  },
  gone: {
    label: "Original workspace removed",
    note: "The workspace these PDFs came from is no longer kept. Only revoking the link here stops it.",
  },
  mixed: {
    label: "Mixed workspaces",
    note: "This link serves PDFs from more than one workspace, so Delete resume leaves it live. Revoke it here.",
  },
  unverified: {
    label: "Unverified",
    note: "Verso cannot verify which workspace some of these PDFs came from, so Delete resume leaves this link live. Revoke it here.",
  },
  none: { label: "No live PDFs" },
};

/** Settings › Public PDFs: shared versions and frozen legacy links, with revocation and quotas.
 * @param props Mounted release store (null for guests), session, and current resumes for labels.
 * @returns Panel content; destructive actions come last and require confirmation.
 * @example <ReleasesPanel releases={releases} session={session} resumes={document.resumes} />
 */
export function ReleasesPanel({
  releases,
  session,
  resumes,
}: {
  releases: Releases | null;
  session?: AccountSession;
  resumes: CareerResume[];
}) {
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const policy = (
    <p className="text-sm text-muted-foreground">
      Public PDFs are served without caching, so stopping sharing or revoking
      applies on the next request. You can share up to {VERSION_SHARE_LIMIT}{" "}
      versions at a time.
    </p>
  );
  if (!releases)
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          {!session || session.kind === "unavailable"
            ? "Public PDFs need accounts, which are not enabled on this deployment."
            : session.kind === "expired"
              ? "Sign in again in Account to manage public PDFs."
              : "Sign in from Account to share version PDFs at unlisted public links. Guest workspaces are never published."}
        </p>
        {policy}
      </div>
    );
  const { store, state } = releases;
  const list = state.list;
  const busy = state.busy !== null;
  const ignore = () => {};
  const act = (work: () => Promise<unknown>) => void work().catch(ignore);
  const resumeName = (id: string) => {
    const resume = resumes.find((item) => item.id === id);
    return resume ? resume.name || "Untitled resume" : null;
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="text-sm">
          Use <strong>Share PDF</strong> on a version in a resume’s Versions
          view. Each shared version has one unlisted link that always shows the
          same PDF.
        </p>
        {policy}
      </div>
      <Separator />
      {state.error && (
        <Alert variant="destructive">
          <AlertTitle>Public PDF action failed</AlertTitle>
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      {!list ? (
        <div className="flex flex-col items-start gap-2">
          <p role="status">
            {state.loading
              ? "Loading public PDFs…"
              : "Public PDFs are not loaded."}
          </p>
          {!state.loading && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => act(() => store.load())}
            >
              Retry
            </Button>
          )}
        </div>
      ) : (
        <>
          <section
            aria-labelledby="shared-versions-heading"
            className="flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="shared-versions-heading" className="font-medium">
                Shared versions
              </h3>
              <p
                className="text-xs text-muted-foreground"
                aria-label="Shared version usage"
              >
                {list.usage.shares} of {VERSION_SHARE_LIMIT} shared
              </p>
            </div>
            {list.shares.length === 0 ? (
              <p className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
                No shared versions.
              </p>
            ) : (
              <ul
                aria-label="Shared versions"
                className="flex flex-col divide-y rounded-xl border bg-card px-4"
              >
                {list.shares.map((share) => {
                  const active = share.slot === "active";
                  const name =
                    (active && resumeName(share.resumeId)) ||
                    (active
                      ? "Untitled resume"
                      : "Resume in the previous workspace");
                  const url = publicUrl(RELEASE_ROUTES.shared(share.token));
                  return (
                    <li
                      key={share.id}
                      aria-label={`Shared version of ${name}`}
                      className="flex flex-col gap-2 py-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium wrap-anywhere">
                          {name}
                        </span>
                        {!active && (
                          <Badge variant="outline">Previous workspace</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Version from {versionDate(share.capturedAt)}
                      </p>
                      <a
                        className="text-sm break-all underline"
                        href={RELEASE_ROUTES.shared(share.token)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {url}
                      </a>
                      <div className="flex flex-wrap gap-2">
                        <CopyLinkButton url={url} label="Copy link" />
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            setConfirming({ kind: "stop-sharing", share, name })
                          }
                        >
                          Stop sharing
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {list.links.length > 0 && (
            <>
              <Separator />
              <LegacyLinks
                links={list.links}
                bytes={list.usage.bytes}
                busy={busy}
                resumeName={resumeName}
                revoke={(release) => act(() => store.revokeRelease(release.id))}
                confirm={setConfirming}
              />
            </>
          )}
        </>
      )}
      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="wrap-anywhere">
              {confirming?.kind === "stop-sharing"
                ? `Stop sharing this version of ${confirming.name}?`
                : confirming?.kind === "delete"
                  ? `Delete release ${confirming.release.number}?`
                  : `Revoke the public link for ${confirming?.kind === "revoke-link" ? confirming.name : ""}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirming?.kind === "stop-sharing"
                ? "Its public link stops working for good. The version stays private, and sharing it again creates a new link."
                : confirming?.kind === "delete"
                  ? "Its numbered link stops working and the stored PDF is removed permanently."
                  : "The latest link and every numbered link stop working, and all of its releases are deleted permanently."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = confirming;
                setConfirming(null);
                if (target?.kind === "stop-sharing")
                  act(() => store.revokeShare(target.share.id));
                else if (target?.kind === "delete")
                  act(() => store.deleteRelease(target.release.id));
                else if (target?.kind === "revoke-link")
                  act(() => store.revokeLink(target.link.id));
              }}
            >
              {confirming?.kind === "stop-sharing"
                ? "Stop sharing"
                : confirming?.kind === "delete"
                  ? "Delete"
                  : "Revoke link"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Legacy public links: frozen latest pointers, copy, revoke, and delete.
 * @param props Links with provenance, stored bytes, busy state, labels, and actions.
 * @returns The Legacy public links section.
 * @example <LegacyLinks links={list.links} bytes={list.usage.bytes} busy={false} resumeName={name} revoke={revoke} confirm={confirm} />
 */
function LegacyLinks({
  links,
  bytes,
  busy,
  resumeName,
  revoke,
  confirm,
}: {
  links: PublicLinkSummary[];
  bytes: number;
  busy: boolean;
  resumeName: (id: string) => string | null;
  revoke: (release: ReleaseSummary) => void;
  confirm: (confirmation: Confirmation) => void;
}) {
  return (
    <section
      aria-labelledby="legacy-links-heading"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="legacy-links-heading" className="font-medium">
            Legacy public links
          </h3>
          <p
            className="text-xs text-muted-foreground"
            aria-label="Legacy release storage usage"
          >
            {fileSize(bytes)} of {fileSize(RELEASE_LIMITS.accountBytes)} used
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          Publishing to these links has ended. Their latest and numbered URLs
          keep serving their current PDFs until you revoke them, and they no
          longer update automatically.
        </p>
      </div>
      {links.map((link) => {
        const { label, note } = PROVENANCE[link.provenance];
        const name =
          (link.provenance === "current" && resumeName(link.resumeId)) ||
          link.resumeName ||
          "Untitled resume";
        const latestUrl = publicUrl(RELEASE_ROUTES.latest(link.token));
        return (
          <section
            key={link.id}
            aria-label={`Legacy public link for ${name}`}
            className="flex flex-col gap-3 rounded-xl border bg-card p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-medium wrap-anywhere">{name}</h4>
              <Badge
                variant={
                  link.provenance === "mixed" ||
                  link.provenance === "unverified"
                    ? "secondary"
                    : "outline"
                }
              >
                {label}
              </Badge>
            </div>
            {note && <p className="text-sm text-muted-foreground">{note}</p>}
            {link.latestReleaseId ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm break-all">
                  Latest:{" "}
                  <a
                    className="underline"
                    href={RELEASE_ROUTES.latest(link.token)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {latestUrl}
                  </a>
                </p>
                <CopyLinkButton url={latestUrl} label="Copy latest link" />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No latest release; the latest link shows nothing.
              </p>
            )}
            <ol className="flex flex-col divide-y" aria-label="Releases">
              {link.releases.map((release) => {
                const latest = release.id === link.latestReleaseId;
                const pinned = publicUrl(
                  RELEASE_ROUTES.pinned(link.token, release.number),
                );
                return (
                  <li
                    key={release.id}
                    aria-label={`Release ${release.number}`}
                    className="flex flex-col gap-2 py-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        Release {release.number}
                      </span>
                      {latest && <Badge>Latest</Badge>}
                      {release.revokedAt && (
                        <Badge variant="outline">
                          <Ban aria-hidden="true" data-icon="inline-start" />
                          Revoked
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {new Date(release.createdAt).toLocaleString()} · revision{" "}
                      {release.revision} · {release.locale} ·{" "}
                      {fileSize(release.bytes)}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {!release.revokedAt && (
                        <CopyLinkButton url={pinned} label="Copy link" />
                      )}
                      {!latest && !release.revokedAt && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => revoke(release)}
                        >
                          Revoke
                        </Button>
                      )}
                      {!latest && (
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={busy}
                          onClick={() => confirm({ kind: "delete", release })}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => confirm({ kind: "revoke-link", link, name })}
              >
                Revoke link
              </Button>
            </div>
          </section>
        );
      })}
    </section>
  );
}
