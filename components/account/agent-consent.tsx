"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { BrandLockup } from "@/components/brand/brand";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import {
  type AgentRequest,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";

/** Ask the signed-in user whether one agent may use the reviews they share. */
export function AgentConsent({
  pending,
  query,
}: {
  pending: { agent: AgentRequest; email: string } | null;
  query: string;
}) {
  const [choice, setChoice] = useState<"allow" | "cancel" | null>(null);
  const [failed, setFailed] = useState(false);

  const decide = async (accept: boolean) => {
    setChoice(accept ? "allow" : "cancel");
    setFailed(false);
    try {
      const response = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accept, oauth_query: query }),
      });
      const { url } = (await response.json()) as { url?: string };
      if (!response.ok || !url) throw new Error("Consent failed");
      window.location.assign(url);
    } catch {
      setFailed(true);
      setChoice(null);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl px-4 py-6 sm:px-10">
        <Link href="/" aria-label="Verso home" className="rounded-md">
          <BrandLockup />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:items-center sm:pt-0">
        <Card className="w-full max-w-md">
          <CardHeader>
            <h1
              data-slot="card-title"
              className="font-heading text-xl leading-snug font-medium wrap-anywhere"
            >
              {pending
                ? `Connect ${pending.agent.name} to Verso?`
                : "This connection request is no longer valid"}
            </h1>
            <CardDescription>
              {pending
                ? `Signed in as ${pending.email}`
                : "Return to your AI agent and connect to Verso again."}
            </CardDescription>
          </CardHeader>
          {pending && (
            <>
              <CardContent className="flex flex-col gap-4 text-sm">
                <div className="flex flex-col gap-1">
                  <p>This agent will be able to:</p>
                  <ul className="list-disc ps-5">
                    {pending.agent.scopes.map((scope) => (
                      <li key={scope}>{REVIEW_SCOPES[scope]}</li>
                    ))}
                  </ul>
                </div>
                <p className="text-muted-foreground">
                  It cannot open the rest of your workspace or change your
                  resumes. You stage and save any edits yourself.
                </p>
                <Alert>
                  <AlertTitle>This is a trial</AlertTitle>
                  <AlertDescription>
                    The agent can read only a fictional resume. None of your
                    resumes or Career details are shared, and its suggestions
                    are checked but not kept.
                  </AlertDescription>
                </Alert>
                <dl className="grid gap-1 wrap-anywhere">
                  <div>
                    <dt className="inline font-medium">Identified by</dt>{" "}
                    <dd className="inline">{pending.agent.clientHost}</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">Returns to</dt>{" "}
                    <dd className="inline">{pending.agent.redirectHost}</dd>
                  </div>
                </dl>
                {pending.agent.local && (
                  <Alert variant="attention">
                    <AlertTitle>This request returns to your device</AlertTitle>
                    <AlertDescription>
                      Allow it only if you just started connecting an agent on
                      this computer.
                    </AlertDescription>
                  </Alert>
                )}
                {failed && (
                  <Alert variant="destructive">
                    <AlertDescription>
                      Your choice could not be sent. Try again, or restart the
                      connection from your agent.
                    </AlertDescription>
                  </Alert>
                )}
              </CardContent>
              <CardFooter className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  disabled={choice !== null}
                  onClick={() => void decide(false)}
                >
                  Cancel
                </Button>
                <Button
                  disabled={choice !== null}
                  aria-busy={choice === "allow"}
                  onClick={() => void decide(true)}
                >
                  {choice === "allow" && (
                    <LoaderCircle
                      data-icon="inline-start"
                      className="motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Allow
                </Button>
              </CardFooter>
            </>
          )}
        </Card>
      </main>
    </div>
  );
}
