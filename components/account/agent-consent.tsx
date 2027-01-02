"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AiAppIcon, knownAiApp } from "@/components/account/ai-app-icon";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import {
  AGENT_SCOPE_GROUPS,
  AGENT_SCOPES,
  type AgentRequest,
} from "@/types-and-constants/agent-review";

/** Ask the signed-in user which permissions one agent may have.
 * Career details starts unselected, so reconnecting an app never adds it silently.
 */
export function AgentConsent({
  pending,
  query,
}: {
  pending: { agent: AgentRequest; email: string } | null;
  query: string;
}) {
  const [choice, setChoice] = useState<"allow" | "cancel" | null>(null);
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState<readonly string[]>(["career"]);
  const groups = AGENT_SCOPE_GROUPS.map(({ scopes, ...group }) => ({
    ...group,
    scopes: scopes.filter((scope) => pending?.agent.scopes.includes(scope)),
  })).filter(({ scopes }) => scopes.length > 0);
  const allowed = groups.filter(({ id }) => !refused.includes(id));

  const decide = async (accept: boolean) => {
    setChoice(accept ? "allow" : "cancel");
    setFailed(false);
    const excluded: readonly string[] = groups
      .filter((group) => !allowed.includes(group))
      .flatMap(({ scopes }) => scopes);
    const scope = new URLSearchParams(query)
      .get("scope")
      ?.split(" ")
      .filter((name) => !excluded.includes(name))
      .join(" ");
    try {
      const response = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accept,
          ...(accept && { scope }),
          oauth_query: query,
        }),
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
            {pending && (
              <AiAppIcon
                app={knownAiApp(pending.agent.clientHost)}
                className="mb-2 size-8"
              />
            )}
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
                <FieldSet className="gap-3">
                  <FieldLegend variant="label">
                    Choose what this agent can use
                  </FieldLegend>
                  <FieldGroup data-slot="checkbox-group" className="gap-3">
                    {groups.map(({ id, label, scopes }) => (
                      <Field key={id} orientation="horizontal">
                        <Checkbox
                          id={`allow-${id}`}
                          checked={!refused.includes(id)}
                          disabled={choice !== null}
                          aria-describedby={`allow-${id}-description`}
                          onCheckedChange={(checked) =>
                            setRefused(
                              checked === true
                                ? refused.filter((item) => item !== id)
                                : [...refused, id],
                            )
                          }
                        />
                        <FieldContent>
                          <FieldLabel htmlFor={`allow-${id}`}>
                            {label}
                          </FieldLabel>
                          <ul
                            id={`allow-${id}-description`}
                            className="list-disc ps-5 text-muted-foreground"
                          >
                            {scopes.map((scope) => (
                              <li key={scope}>{AGENT_SCOPES[scope]}</li>
                            ))}
                          </ul>
                        </FieldContent>
                      </Field>
                    ))}
                  </FieldGroup>
                </FieldSet>
                <p className="text-muted-foreground">
                  It sees only what you send to it, and it cannot change
                  anything in Verso. You review and save every suggestion
                  yourself.
                </p>
                <p className="text-muted-foreground">
                  Connecting shares nothing. What you send later goes to the
                  agent and its provider. A resume review includes the contact
                  details your resume prints. You can disconnect it in Settings
                  › AI.
                </p>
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
                  disabled={choice !== null || !allowed.length}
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
