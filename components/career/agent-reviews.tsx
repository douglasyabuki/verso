"use client";

import { ExternalLink, LoaderCircle } from "lucide-react";
import { useState } from "react";

import { CopyLinkButton } from "@/components/career/copy-link";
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
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DisclosureChevron,
  DisclosureGuide,
  DisclosureLabel,
  disclosureTriggerClassName,
} from "@/components/ui/disclosure";
import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import {
  type AgentReviewSummary,
  CHATGPT_PLUGINS_URL,
  claudeConnectorLink,
} from "@/types-and-constants/agent-review";

/** Show a stored time in the reader's format. */
export const reviewTime = (value: string) => new Date(value).toLocaleString();

/** Count suggestions in words. */
export const suggestionCount = (count: number) =>
  count === 1 ? "1 suggestion" : `${count} suggestions`;

/** Tell the user how to restore an app that is allowed but lost its access.
 * @param props App name, and whether to warn about Disconnect beside it.
 * @returns One short paragraph.
 * @example {app.needsReconnect && <ReconnectHint name={app.name} />}
 */
export function ReconnectHint({
  name,
  besideDisconnect = false,
}: {
  name: string;
  besideDisconnect?: boolean;
}) {
  return (
    <p className="text-sm wrap-anywhere">
      {name} can’t open your reviews right now. Reconnect Verso in {name}’s own
      settings.
      {besideDisconnect &&
        " Don’t choose Disconnect here, because it deletes reviews still waiting for the app."}
    </p>
  );
}

/** Offer shortcuts for adding Verso to Claude or ChatGPT, and steps for any other AI app.
 * @param props Connector address.
 * @returns Shortcut links, then collapsed manual steps with a copy button.
 * @example <ConnectorSteps url={connections.connectorUrl} />
 */
export function ConnectorSteps({ url }: { url: string }) {
  const [copy, setCopy] = useState<"copied" | "failed" | null>(null);
  const [manual, setManual] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <a
          href={claudeConnectorLink(url)}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Add to Claude
          <ExternalLink data-icon="inline-end" aria-hidden="true" />
        </a>
        <a
          href={CHATGPT_PLUGINS_URL}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "outline", size: "sm" })}
          // The link still opens, so a refused copy cannot block it.
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopy("copied");
            } catch {
              setCopy("failed");
              setManual(true);
            }
          }}
        >
          Open ChatGPT
          <ExternalLink data-icon="inline-end" aria-hidden="true" />
        </a>
      </div>
      <p className="text-muted-foreground">
        For ChatGPT, Verso copies its address for you to paste as a custom MCP
        server.
      </p>
      <p role="status" className={copy ? undefined : "sr-only"}>
        {copy === "copied" && "Address copied."}
        {copy === "failed" &&
          "Clipboard unavailable. Copy the address below instead."}
      </p>
      <p>
        Then sign in to Verso and choose{" "}
        <strong className="font-medium">Allow</strong>.
      </p>
      <Collapsible open={manual} onOpenChange={setManual}>
        <CollapsibleTrigger
          render={<Button size="sm" variant="ghost" />}
          className={disclosureTriggerClassName}
        >
          <DisclosureChevron />
          <DisclosureLabel>Add it manually</DisclosureLabel>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <DisclosureGuide>
            <ol className="flex list-decimal flex-col gap-2 ps-5">
              <li>
                <span>Copy the Verso address:</span>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 rounded-lg border p-1 ps-3">
                  <code className="min-w-0 flex-1 text-xs wrap-anywhere">
                    {url}
                  </code>
                  <CopyLinkButton url={url} />
                </div>
              </li>
              <li>
                In your AI app’s settings, add a custom connector (also called
                an MCP server) with that address.
              </li>
            </ol>
          </DisclosureGuide>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** List reviews sent to connected apps, with their suggestions when ready.
 * @param props Mounted store, reviews to list, the opener, and whether opening is blocked.
 * @returns The list with removal confirmation, or nothing when there are none.
 * @example <AgentReviewList agents={agents} reviews={forThisResume} onOpen={openSuggestions} />
 */
export function AgentReviewList({
  agents,
  reviews,
  label,
  showResume = false,
  onOpen,
}: {
  agents: AgentReviews;
  reviews: AgentReviewSummary[];
  label: string;
  /** Name each resume when the list covers several. */
  showResume?: boolean;
  /** Omitted where suggestions cannot be opened. */
  onOpen?: (review: AgentReviewSummary) => void;
}) {
  const [removing, setRemoving] = useState<AgentReviewSummary | null>(null);
  const { store, state } = agents;
  if (!reviews.length) return null;
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">{label}</h4>
      <ul className="flex flex-col divide-y rounded-xl border px-3">
        {reviews.map((review) => {
          const { id, proposal, appName, revision, resumeName } = review;
          return (
            <li
              key={id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <span className="min-w-0 wrap-anywhere">
                {showResume && `${resumeName || "Untitled resume"} · `}
                {appName} · revision {revision} ·{" "}
                {proposal ? (
                  <>
                    <strong className="font-medium">
                      {suggestionCount(proposal.edits)}
                    </strong>
                    {proposal.handled && ", changes saved"}, kept until{" "}
                    {reviewTime(proposal.keptUntil)}
                  </>
                ) : (
                  <>waiting, open until {reviewTime(review.expiresAt)}</>
                )}
              </span>
              <span className="flex gap-2">
                {proposal && onOpen && (
                  <Button size="xs" onClick={() => onOpen(review)}>
                    Review suggestions
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="outline"
                  disabled={state.busy !== null}
                  aria-busy={state.busy === id}
                  onClick={() => setRemoving(review)}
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
              </span>
            </li>
          );
        })}
      </ul>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {removing?.proposal
                ? "Remove these suggestions?"
                : "Remove this review?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.proposal
                ? "Verso deletes the suggestions and the review they answer. Changes you already staged stay in their editors."
                : `${removing?.appName} can no longer read or answer it.`}{" "}
              Verso cannot recall what {removing?.appName} already read.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const review = removing;
                setRemoving(null);
                if (!review) return;
                store.remove(review).catch(() => {
                  // A refused removal means newer suggestions; show them.
                  void store.load({ supersede: true }).catch(() => {});
                });
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
