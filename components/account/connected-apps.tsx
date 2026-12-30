"use client";

import { CircleAlert, LoaderCircle, RefreshCw, Unlink } from "lucide-react";
import { useState } from "react";

import {
  AgentReviewList,
  ConnectorSteps,
  ReconnectHint,
  reviewTime,
} from "@/components/career/agent-reviews";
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
import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import {
  type AgentApp,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";

/** Settings › Account › Connected AI apps: what each app may do, its last use, and how to stop it.
 * @param props Owner's connector store and state.
 * @returns The section, or nothing when the connector is off and nothing is stored.
 * @example <ConnectedApps agents={agents} />
 */
export function ConnectedApps({ agents }: { agents: AgentReviews }) {
  const [leaving, setLeaving] = useState<AgentApp | null>(null);
  const { store, state } = agents;
  const { connections, busy, error } = state;
  if (
    connections &&
    !connections.connectorUrl &&
    !connections.apps.length &&
    !connections.reviews.length
  )
    return null;
  return (
    <section
      aria-labelledby="connected-apps-title"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <h3 id="connected-apps-title" className="font-medium">
          Connected AI apps
        </h3>
        <p className="text-sm text-muted-foreground">
          Apps such as ChatGPT or Claude that can read the resume reviews you
          send to them. They cannot open the rest of your workspace or change
          it. Signing out of Verso does not disconnect them.
        </p>
      </div>
      {!connections && !error && <p role="status">Checking connected apps…</p>}
      {!connections && error && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm">
          <p>Connected AI apps could not be loaded.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void store.load({ supersede: true }).catch(() => {})}
          >
            <RefreshCw data-icon="inline-start" aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}
      {connections && (
        <>
          {connections.apps.length ? (
            <ul className="flex flex-col divide-y rounded-xl border bg-card">
              {connections.apps.map((app) => (
                <li
                  key={app.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 text-xs text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium wrap-anywhere text-foreground">
                        {app.name}
                      </p>
                      {app.needsReconnect && (
                        <Badge variant="attention">
                          <CircleAlert
                            data-icon="inline-start"
                            aria-hidden="true"
                          />
                          Needs reconnecting
                        </Badge>
                      )}
                    </div>
                    {app.needsReconnect && (
                      <div className="my-1 text-foreground">
                        <ReconnectHint name={app.name} besideDisconnect />
                      </div>
                    )}
                    <p className="wrap-anywhere">Identified by {app.host}</p>
                    <p>
                      Connected {reviewTime(app.connectedAt)} ·{" "}
                      {app.lastUsedAt
                        ? `last used ${reviewTime(app.lastUsedAt)}`
                        : "not used yet"}
                    </p>
                    <ul className="list-disc ps-4">
                      {app.scopes.map((scope) => (
                        <li key={scope}>{REVIEW_SCOPES[scope]}</li>
                      ))}
                    </ul>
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
            <p className="text-sm">No AI apps are connected.</p>
          )}
          {!connections.reviews.length && error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AgentReviewList
            agents={agents}
            reviews={connections.reviews}
            label="Sent reviews"
            showResume
          />
          {connections.connectorUrl && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">
                Connect an AI app
              </summary>
              <div className="mt-2">
                <ConnectorSteps url={connections.connectorUrl} />
              </div>
            </details>
          )}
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
              It stops reading and answering reviews at once, and reviews still
              waiting for it are deleted. Suggestions it already sent stay until
              they expire. Verso cannot recall what it already read.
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
    </section>
  );
}
