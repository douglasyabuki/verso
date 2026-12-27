import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";

import { AgentConsent } from "@/components/account/agent-consent";
import { readAgentRequest } from "@/lib/account/agent-request";

export const metadata: Metadata = {
  title: "Connect an agent · Verso",
  robots: { index: false },
};

/** Rebuild the signed query, keeping repeated parameters. */
async function PendingRequest({
  searchParams,
}: Pick<PageProps<"/connect">, "searchParams">) {
  const query = new URLSearchParams(
    Object.entries(await searchParams).flatMap(([name, value]) =>
      [value ?? []].flat().map((item) => [name, item]),
    ),
  ).toString();
  const pending = await readAgentRequest(query, await headers());
  return <AgentConsent pending={pending} query={query} />;
}

export default function ConnectPage({ searchParams }: PageProps<"/connect">) {
  return (
    <Suspense>
      <PendingRequest searchParams={searchParams} />
    </Suspense>
  );
}
