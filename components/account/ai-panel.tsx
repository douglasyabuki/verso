"use client";

import {
  Check,
  CircleAlert,
  LoaderCircle,
  LogIn,
  RefreshCw,
  Unlink,
  UserRoundPlus,
} from "lucide-react";
import { useState } from "react";

import { openAuthPage } from "@/components/account/account-panel";
import { AiAppIcon, knownAiApp } from "@/components/account/ai-app-icon";
import { ReviewLinks } from "@/components/account/review-links";
import { BrandLoading } from "@/components/brand/brand-loading";
import {
  ConnectorSteps,
  ReconnectHint,
  reviewTime,
  SentReviews,
} from "@/components/career/agent-reviews";
import {
  CareerExchanges,
  CareerPermissionHint,
} from "@/components/career/career-agents";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import type { Releases } from "@/hooks/releases/use-releases";
import type { AccountSession } from "@/stores/account/session";
import {
  AGENT_REVIEW_LIMITS,
  AGENT_SCOPES,
  type AgentApp,
  type AgentReviewSummary,
  allows,
  type CareerProposalSummary,
} from "@/types-and-constants/agent-review";

/** Settings › AI: connected apps, what was exchanged with them, and review links.
 * @param props Session, the owner's connector and release stores (null for guests), and the openers for received suggestions.
 * @returns Panel content, or what to do first when nobody is signed in.
 * @example <AiPanel session={session} agents={agents} releases={releases} onSuggestions={open} onCareerSuggestions={openCareer} />
 */
export function AiPanel({
  session,
  agents,
  releases,
  onSuggestions,
  onCareerSuggestions,
}: {
  session?: AccountSession;
  agents: AgentReviews | null;
  releases: Releases | null;
  onSuggestions: (review: AgentReviewSummary) => void;
  onCareerSuggestions: (proposal: CareerProposalSummary) => void;
}) {
  if (!session || session.kind === "unavailable")
    return (
      <p>
        Connecting AI apps needs accounts, which are not enabled on this
        deployment.
      </p>
    );
  if (session.kind === "loading")
    return <BrandLoading variant="inline" message="Checking sign-in…" />;
  if (session.kind === "error") return <p role="alert">{session.message}</p>;
  if (session.kind === "expired")
    return <p>Sign in again in Account to manage AI apps.</p>;
  if (session.kind === "guest")
    return (
      <>
        <p>
          Sign in to connect an AI app such as ChatGPT or Claude. You can then
          send it a resume review or Career details, and get its suggestions
          back in Verso.
        </p>
        <p className="text-muted-foreground">
          Without an account, you can still use everything in the AI menu and
          share the files yourself.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => openAuthPage("sign-in")}>
            <LogIn data-icon="inline-start" aria-hidden="true" />
            Sign in
          </Button>
          <Button variant="outline" onClick={() => openAuthPage("sign-up")}>
            <UserRoundPlus data-icon="inline-start" aria-hidden="true" />
            Create an account
          </Button>
        </div>
      </>
    );
  return (
    <>
      {agents && (
        <ConnectedApps
          agents={agents}
          onSuggestions={onSuggestions}
          onCareerSuggestions={onCareerSuggestions}
        />
      )}
      {agents && releases && <Separator />}
      {releases && <ReviewLinks releases={releases} />}
    </>
  );
}

/** Connected apps, how to add one, and what was exchanged with them.
 * With the connector off, only what is already stored stays manageable.
 */
function ConnectedApps({
  agents,
  onSuggestions,
  onCareerSuggestions,
}: {
  agents: AgentReviews;
  onSuggestions: (review: AgentReviewSummary) => void;
  onCareerSuggestions: (proposal: CareerProposalSummary) => void;
}) {
  const [leaving, setLeaving] = useState<AgentApp | null>(null);
  const { store, state } = agents;
  const { connections, busy, error } = state;
  return (
    <>
      {connections && error && (
        <Alert variant="destructive">
          <AlertTitle>AI app action failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <SettingsSection
        title="Connected AI apps"
        description="They see only what you send to them, and cannot change your workspace. Signing out of Verso does not disconnect them."
      >
        {!connections ? (
          error ? (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p>Connected AI apps could not be loaded.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void store.load({ supersede: true }).catch(() => {})
                }
              >
                <RefreshCw data-icon="inline-start" aria-hidden="true" />
                Retry
              </Button>
            </div>
          ) : (
            <p role="status">Checking connected apps…</p>
          )
        ) : connections.apps.length ? (
          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {connections.apps.map((app) => (
              <li
                key={app.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
                  <AiAppIcon
                    app={knownAiApp(app.host)}
                    className="size-5 shrink-0"
                  />
                  <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                    <p className="text-sm font-medium wrap-anywhere text-foreground">
                      {app.name}
                    </p>
                    {app.needsReconnect ? (
                      <>
                        <Badge variant="attention">
                          <CircleAlert
                            data-icon="inline-start"
                            aria-hidden="true"
                          />
                          Needs reconnecting
                        </Badge>
                        <div className="text-foreground">
                          <ReconnectHint name={app.name} besideDisconnect />
                        </div>
                      </>
                    ) : (
                      <p className="flex items-center gap-1 text-success-foreground">
                        <Check className="size-3" aria-hidden="true" />
                        Connected
                      </p>
                    )}
                    <p className="wrap-anywhere">
                      Identified by {app.host} · connected{" "}
                      {reviewTime(app.connectedAt)} ·{" "}
                      {app.lastUsedAt
                        ? `last used ${reviewTime(app.lastUsedAt)}`
                        : "not used yet"}
                    </p>
                    <ul aria-label="Permissions" className="list-disc ps-4">
                      {app.scopes.map((scope) => (
                        <li key={scope}>{AGENT_SCOPES[scope]}</li>
                      ))}
                    </ul>
                    {!allows(app, "career") && (
                      <div className="text-foreground">
                        <CareerPermissionHint name={app.name} />
                      </div>
                    )}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  aria-label={`Disconnect ${app.name}`}
                  onClick={() => setLeaving(app)}
                >
                  {busy === app.id ? (
                    <LoaderCircle
                      data-icon="inline-start"
                      aria-hidden="true"
                      className="motion-safe:animate-spin"
                    />
                  ) : (
                    <Unlink data-icon="inline-start" aria-hidden="true" />
                  )}
                  {busy === app.id ? "Disconnecting…" : "Disconnect"}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-3 text-muted-foreground">
            {connections.connectorUrl
              ? "No AI apps are connected."
              : "Connecting AI apps is not turned on for this deployment."}
          </p>
        )}
      </SettingsSection>
      {connections?.connectorUrl && (
        <SettingsSection
          title={
            connections.apps.length ? "Connect another app" : "Connect an app"
          }
        >
          <ConnectorSteps url={connections.connectorUrl} />
        </SettingsSection>
      )}
      {connections &&
        (connections.connectorUrl || connections.reviews.length > 0) && (
          <>
            <Separator />
            <SettingsSection
              title="Sent reviews"
              description={`An app can read a review for ${AGENT_REVIEW_LIMITS.hours} hours. Its suggestions are kept for ${AGENT_REVIEW_LIMITS.suggestionDays} days.`}
              action={
                <p
                  className="text-xs text-muted-foreground"
                  aria-label="Sent review usage"
                >
                  {connections.reviews.length} of {AGENT_REVIEW_LIMITS.reviews}{" "}
                  kept
                </p>
              }
            >
              {connections.reviews.length ? (
                <SentReviews
                  agents={agents}
                  reviews={connections.reviews}
                  showResume
                  onOpen={onSuggestions}
                />
              ) : (
                <p className="rounded-xl border border-dashed px-4 py-3 text-muted-foreground">
                  No sent reviews.
                </p>
              )}
            </SettingsSection>
          </>
        )}
      {connections &&
        (connections.connectorUrl ||
          connections.careerShares.length > 0 ||
          connections.careerProposals.length > 0) && (
          <>
            <Separator />
            <SettingsSection
              title="Career details"
              description={`An app can read what you send for ${AGENT_REVIEW_LIMITS.hours} hours. Its suggestions are kept for ${AGENT_REVIEW_LIMITS.suggestionDays} days.`}
            >
              <CareerExchanges agents={agents} onOpen={onCareerSuggestions} />
            </SettingsSection>
          </>
        )}
      <AlertDialog
        open={leaving !== null}
        onOpenChange={(open) => !open && setLeaving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {leaving?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It stops reading and sending at once. Reviews still waiting for it
              and Career details you sent to it are deleted. Suggestions it
              already sent stay until they expire. Verso cannot recall what it
              already read.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const app = leaving;
                setLeaving(null);
                if (app) void store.disconnect(app.id).catch(() => {});
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
