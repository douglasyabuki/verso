"use client";

import {
  Clock,
  Copy,
  LoaderCircle,
  MessageSquareText,
  Send,
} from "lucide-react";
import { useId, useState } from "react";

import {
  ConnectorSteps,
  ReconnectHint,
  reviewTime,
  suggestionCount,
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
import { Field, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import {
  CAREER_GOALS,
  type CareerDetailsExport,
  type CareerShareSelection,
} from "@/lib/career/career-share";
import { canonicalJson, sha256Hex } from "@/lib/career/output";
import { OwnerRequestError } from "@/stores/account/owner-request";
import type { CareerHead } from "@/stores/career/persistence";
import {
  AGENT_REVIEW_LIMITS,
  type AgentApp,
  allows,
  type CareerProposalSummary,
  type CareerShareSummary,
} from "@/types-and-constants/agent-review";

const entryCount = (count: number) =>
  count === 1 ? "1 entry" : `${count} entries`;

/** Explain how an app that only has resume reviews can gain Career details. */
export function CareerPermissionHint({ name }: { name: string }) {
  return (
    <p className="text-sm wrap-anywhere">
      {name} can use resume reviews only. To add Career details, reconnect Verso
      in {name}’s own settings and select Career details.
    </p>
  );
}

/** Show the message that starts the work in the connected app. */
function StartMessage({ message }: { message: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <>
      <p className="w-full rounded-lg border bg-background p-2 wrap-anywhere select-all">
        {message}
      </p>
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(message);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        <Copy data-icon="inline-start" aria-hidden="true" />
        Copy message
      </Button>
      {copied !== null && (
        <p role="status" className="text-muted-foreground">
          {copied
            ? "Message copied."
            : "Clipboard unavailable. Select and copy the message above."}
        </p>
      )}
    </>
  );
}

/** Send the chosen Career details to one connected AI app, or start without sharing.
 * @param props Connector, saved workspace, the reviewed choice with its exact details, and callbacks.
 * @returns The connected option of the handoff, or nothing while the connector is off.
 * @example <CareerSendPanel agents={agents} head={head} handoffId={id} selection={selection} details={details} onChanged={refresh} />
 */
export function CareerSendPanel({
  agents,
  head,
  handoffId,
  selection,
  details,
  onChanged,
}: {
  agents: AgentReviews;
  head: CareerHead;
  handoffId: string;
  selection: CareerShareSelection;
  /** Null when the user shares nothing. */
  details: CareerDetailsExport | null;
  /** The saved workspace differs from the one on screen. */
  onChanged: () => void;
}) {
  const id = useId();
  const { store, state } = agents;
  const { connections, busy } = state;
  const [picked, setPicked] = useState("");
  const [asking, setAsking] = useState<AgentApp | null>(null);
  const [error, setError] = useState("");
  if (!connections)
    return state.error ? (
      <section className="flex flex-col items-start gap-2 rounded-xl border p-4">
        <p role="alert">Connected AI apps could not be loaded. {state.error}</p>
        <Button
          size="xs"
          variant="outline"
          onClick={() => void store.load({ supersede: true }).catch(() => {})}
        >
          Retry
        </Button>
      </section>
    ) : null;
  const { connectorUrl, careerShares } = connections;
  const { collectionId } = head;
  if (!connectorUrl || !collectionId) return null;
  const apps = connections.apps.filter((app) => allows(app, "career"));
  const limited = connections.apps.filter((app) => !allows(app, "career"));
  const app = apps.find((item) => item.id === picked) ?? apps[0];
  const sent = careerShares.find((share) => share.handoffId === handoffId);
  const sending = busy === "send";
  const send = async (target: AgentApp) => {
    if (!details) return;
    setError("");
    const request = {
      appId: target.id,
      collectionId,
      workspaceId: head.workspaceId,
      generation: head.generation,
      revision: head.revision,
      handoffId,
      selection,
      detailsSha256: await sha256Hex(canonicalJson(details)),
    };
    try {
      await store.sendCareer(canonicalJson(request), request);
      setAsking(null);
    } catch (problem) {
      setError((problem as Error).message);
      if (problem instanceof OwnerRequestError && problem.code === "conflict") {
        onChanged();
        void store.load({ supersede: true }).catch(() => {});
      }
    }
  };
  const entries = details?.sections.reduce(
    (sum, section) => sum + section.entries.length,
    0,
  );
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <h3 id={`${id}-heading`} className="font-medium">
        Use a connected AI
      </h3>
      {!connections.apps.length && (
        <>
          <p className="text-muted-foreground">
            Optional. Connect ChatGPT, Claude, or another AI app once, and
            select Career details when it asks. Its suggestions then arrive here
            without copying or pasting.
          </p>
          <ConnectorSteps url={connectorUrl} />
        </>
      )}
      {!app &&
        limited.map(({ id: appId, name }) => (
          <CareerPermissionHint key={appId} name={name} />
        ))}
      {app && (
        <>
          {apps.length > 1 && (
            <RadioGroup
              aria-label="AI app"
              value={app.id}
              onValueChange={(value: string) => setPicked(value)}
            >
              {apps.map((item) => (
                <Field key={item.id} orientation="horizontal">
                  <RadioGroupItem id={`${id}-${item.id}`} value={item.id} />
                  <FieldLabel htmlFor={`${id}-${item.id}`}>
                    {item.name} ({item.host})
                  </FieldLabel>
                </Field>
              ))}
            </RadioGroup>
          )}
          {app.needsReconnect && <ReconnectHint name={app.name} />}
          {details ? (
            <>
              <p className="text-muted-foreground">
                The app can read the details you chose for{" "}
                {AGENT_REVIEW_LIMITS.hours} hours. Its suggestions arrive here.
              </p>
              <Button
                className="self-start"
                variant={sent ? "outline" : "default"}
                disabled={busy !== null}
                onClick={() => {
                  setError("");
                  setAsking(app);
                }}
              >
                <Send data-icon="inline-start" aria-hidden="true" />
                {sent ? `Send again to ${app.name}` : `Send to ${app.name}`}
              </Button>
            </>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-xl bg-muted/50 p-3">
              <p>
                You share nothing, so there is nothing to send. Paste this
                message in {app.name}. Its suggestions arrive here.
              </p>
              <StartMessage message="Use Verso to add my career information. Get the Career details guide, ask me questions, and send your suggestions to Verso." />
            </div>
          )}
          {details && sent && (
            <div className="flex flex-col items-start gap-2 rounded-xl bg-muted/50 p-3">
              <p role="status">
                <span className="font-medium">Sent to {sent.appName}.</span> Now
                ask it to start. It can read these details until{" "}
                {reviewTime(sent.expiresAt)}.
              </p>
              <StartMessage message="Use Verso to help me with my Career details. Read every part of the details I just sent you, ask me questions, and send your suggestions to Verso." />
            </div>
          )}
        </>
      )}
      <AlertDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open && !sending) setAsking(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Send these Career details to {asking?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Only {asking?.name} can read them, for {AGENT_REVIEW_LIMITS.hours}{" "}
              hours or until you remove them. Verso cannot recall what it
              already read.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <dl className="grid gap-1 text-sm wrap-anywhere">
            {[
              ["Recipient", `${asking?.name} (${asking?.host})`],
              [
                "Task",
                (selection.goals.length
                  ? selection.goals
                  : (Object.keys(CAREER_GOALS) as (keyof typeof CAREER_GOALS)[])
                )
                  .map((goal) => CAREER_GOALS[goal])
                  .join(", "),
              ],
              [
                "Sections",
                details?.sections.length
                  ? `${details.sections.map(({ name, kind }) => name || kind).join(", ")} (${entryCount(entries ?? 0)})`
                  : "None",
              ],
              [
                "Contact details",
                selection.contact ? "Included" : "Not shared",
              ],
              ["Summary", selection.summary ? "Included" : "Not shared"],
            ].map(([term, value]) => (
              <div key={term}>
                <dt className="inline font-medium">{term}:</dt>{" "}
                <dd className="inline">{value}</dd>
              </div>
            ))}
          </dl>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={sending}
              aria-busy={sending}
              onClick={() => {
                if (asking) void send(asking);
              }}
            >
              {sending ? "Sending…" : `Send to ${asking?.name}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

type Exchange =
  | { kind: "share"; item: CareerShareSummary }
  | { kind: "proposal"; item: CareerProposalSummary };

/** List Career details that apps can read and the suggestions they sent.
 * @param props Mounted connector and the opener for suggestions.
 * @returns One list with confirmed removal, or a note when it is empty.
 * @example <CareerExchanges agents={agents} onOpen={openCareerSuggestions} />
 */
export function CareerExchanges({
  agents,
  onOpen,
}: {
  agents: AgentReviews;
  onOpen: (proposal: CareerProposalSummary) => void;
}) {
  const { store, state } = agents;
  const [removing, setRemoving] = useState<Exchange | null>(null);
  const { careerShares = [], careerProposals = [] } = state.connections ?? {};
  const rows: Exchange[] = [
    ...careerProposals.map((item) => ({ kind: "proposal" as const, item })),
    ...careerShares.map((item) => ({ kind: "share" as const, item })),
  ];
  if (!rows.length)
    return (
      <p className="rounded-xl border border-dashed px-4 py-3 text-muted-foreground">
        No Career details sent, and no suggestions received.
      </p>
    );
  return (
    <>
      <ul className="flex flex-col divide-y rounded-xl border bg-card px-4">
        {rows.map((row) => {
          const { id, appName } = row.item;
          return (
            <li key={id} className="flex flex-col gap-2 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 font-medium wrap-anywhere">
                  {appName}
                </span>
                {row.kind === "share" ? (
                  <Badge variant="outline">
                    <Clock data-icon="inline-start" aria-hidden="true" />
                    Can read
                  </Badge>
                ) : (
                  <Badge variant={row.item.handled ? "success" : "secondary"}>
                    <MessageSquareText
                      data-icon="inline-start"
                      aria-hidden="true"
                    />
                    {row.item.handled
                      ? "Changes saved"
                      : `${suggestionCount(row.item.changes)} ready`}
                  </Badge>
                )}
              </div>
              <p className="text-xs wrap-anywhere text-muted-foreground">
                {row.kind === "share"
                  ? `${entryCount(row.item.entries)}${row.item.contact ? " and contact details" : ""} · open until ${reviewTime(row.item.expiresAt)}`
                  : `Received ${reviewTime(row.item.receivedAt)} · kept until ${reviewTime(row.item.keptUntil)}`}
              </p>
              <div className="flex flex-wrap gap-2">
                {row.kind === "proposal" && (
                  <Button
                    size="sm"
                    variant={row.item.handled ? "outline" : "default"}
                    onClick={() => onOpen(row.item)}
                  >
                    Review suggestions
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={state.busy !== null}
                  aria-busy={state.busy === id}
                  onClick={() => setRemoving(row)}
                >
                  {state.busy === id && (
                    <LoaderCircle
                      data-icon="inline-start"
                      aria-hidden="true"
                      className="motion-safe:animate-spin"
                    />
                  )}
                  Remove
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {removing?.kind === "proposal"
                ? "Remove these suggestions?"
                : "Stop sharing these Career details?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.kind === "proposal"
                ? "Verso deletes them from your account. A review you already started in this browser stays, and so do your saved Career details."
                : `${removing?.item.appName} can no longer read them. Verso cannot recall what it already read. Suggestions it sent stay.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const row = removing;
                setRemoving(null);
                if (!row) return;
                (row.kind === "share"
                  ? store.removeCareerShare(row.item)
                  : store.removeCareerProposal(row.item)
                ).catch(() => {
                  // A refused removal means a newer version; show it.
                  void store.load({ supersede: true }).catch(() => {});
                });
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
