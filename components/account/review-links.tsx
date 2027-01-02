"use client";

import { useState } from "react";

import { PublicLink } from "@/components/career/copy-link";
import { SettingsSection } from "@/components/career/settings-section";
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
import { Button } from "@/components/ui/button";
import type { Releases } from "@/hooks/releases/use-releases";
import {
  RELEASE_ROUTES,
  REVIEW_LINK_LIMITS,
  type ReviewLinkSummary,
} from "@/types-and-constants/releases";

/** Settings › AI › Review links: active links of every resume, each opening the exact files an agent was given.
 * @param props Mounted release store, which also holds the shared version PDFs.
 * @returns The section with its own loading, error, and revocation states.
 * @example <ReviewLinks releases={releases} />
 */
export function ReviewLinks({ releases }: { releases: Releases }) {
  const [revoking, setRevoking] = useState<ReviewLinkSummary | null>(null);
  const { store, state } = releases;
  const links = state.list?.reviewLinks;
  return (
    <SettingsSection
      title="Review links"
      description={`Created from Review a resume with AI. Each link shares one saved review for ${REVIEW_LINK_LIMITS.hours} hours and never shows later changes.`}
      action={
        links && (
          <p
            className="text-xs text-muted-foreground"
            aria-label="Review link usage"
          >
            {links.length} of {REVIEW_LINK_LIMITS.links} active
          </p>
        )
      }
    >
      {state.error && (
        <Alert variant="destructive">
          <AlertTitle>Review links need attention</AlertTitle>
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      {!links ? (
        <div className="flex flex-col items-start gap-2">
          <p role="status">
            {state.loading
              ? "Loading review links…"
              : "Review links are not loaded."}
          </p>
          {!state.loading && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void store.load().catch(() => {})}
            >
              Retry
            </Button>
          )}
        </div>
      ) : links.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
          No active review links.
        </p>
      ) : (
        <ul
          aria-label="Review links"
          className="flex flex-col divide-y rounded-xl border bg-card px-4"
        >
          {links.map((link) => {
            const name = link.resumeName || "Untitled resume";
            return (
              <li
                key={link.id}
                aria-label={`Review link for ${name}`}
                className="flex flex-col gap-2 py-3"
              >
                <span className="font-medium wrap-anywhere">{name}</span>
                <p className="text-xs text-muted-foreground">
                  Revision {link.revision} ·{" "}
                  {link.pdfBytes === null ? "JSON only" : "PDF and JSON"} ·
                  expires {new Date(link.expiresAt).toLocaleString()}
                </p>
                <PublicLink path={RELEASE_ROUTES.review(link.token)} />
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={state.busy !== null}
                    onClick={() => setRevoking(link)}
                  >
                    Revoke
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <AlertDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="wrap-anywhere">
              Revoke the review link for{" "}
              {revoking?.resumeName || "Untitled resume"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Its page and files stop working for good. Copies already opened or
              downloaded cannot be recalled.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const link = revoking;
                setRevoking(null);
                if (link) void store.revokeReviewLink(link.id).catch(() => {});
              }}
            >
              Revoke link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  );
}
