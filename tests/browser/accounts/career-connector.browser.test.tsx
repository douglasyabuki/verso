import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { AgentConsent } from "@/components/account/agent-consent";
import { CareerSendPanel } from "@/components/career/career-agents";
import { useAgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import {
  defaultShareSelection,
  exportCareerDetails,
} from "@/lib/career/career-share";
import { createCareerDocument } from "@/lib/career/model";
import {
  AGENT_SCOPES,
  type AgentConnections,
  type AgentScope,
  type CareerShareRequest,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";

// Next.js links read build-time variables that only its own bundler provides.
vi.mock("next/link", () => ({
  __esModule: true,
  default: (props: React.ComponentProps<"a">) => <a {...props} />,
}));

const document = createCareerDocument();
const head = {
  workspaceId: "workspace",
  collectionId: "8c0ad1f1-5b0a-4a39-9f5f-6c1f4f3f8a10",
  revision: 4,
  generation: 0,
  document,
};
const selection = defaultShareSelection(document);
const details = exportCareerDetails(
  document,
  { handoffId: "h-1", workspaceId: "workspace", revision: 4 },
  selection,
);
const app = (name: string, scopes: object = AGENT_SCOPES) => ({
  id: name.toLowerCase(),
  name,
  host: `${name.toLowerCase()}.example`,
  scopes: Object.keys(scopes) as AgentScope[],
  connectedAt: "2026-12-27T00:00:00.000Z",
  lastUsedAt: null,
  needsReconnect: false,
});

let connections: AgentConnections;
let sends: CareerShareRequest[];
/** Answer of the next sends; the default stores the share. */
let answers: (() => Response | Promise<Response>)[];

beforeEach(() => {
  sends = [];
  answers = [];
  vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    if (init?.method !== "POST") return Response.json(connections);
    const request = JSON.parse(init.body as string) as CareerShareRequest;
    sends.push(request);
    connections = {
      ...connections,
      careerShares: [
        {
          id: request.operationId,
          handoffId: request.handoffId,
          appName: "Claude",
          entries: 0,
          contact: request.selection.contact,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        },
      ],
    };
    return (
      answers.shift()?.() ??
      Response.json({
        connections,
        sentId: request.operationId,
        replayed: false,
      })
    );
  });
});
afterEach(() => vi.restoreAllMocks());

function Panel({
  shared = true,
  onChanged = () => {},
}: {
  shared?: boolean;
  onChanged?: () => void;
}) {
  const agents = useAgentReviews({
    session: { kind: "authenticated", sessionId: "session" } as never,
  });
  return (
    <CareerSendPanel
      agents={agents!}
      head={head as never}
      handoffId="h-1"
      selection={selection}
      details={shared ? details : null}
      onChanged={onChanged}
    />
  );
}
const list = (apps: AgentConnections["apps"]): AgentConnections => ({
  connectorUrl: "https://verso.example/api/mcp",
  apps,
  reviews: [],
  careerShares: [],
  careerProposals: [],
});

it("sends only after confirmation and resends the same request when the answer is lost", async () => {
  connections = list([app("ChatGPT", REVIEW_SCOPES), app("Claude")]);
  await render(<Panel />);
  // An app without the permission is never offered.
  await expect
    .element(page.getByRole("button", { name: "Send to Claude" }))
    .toBeVisible();
  expect(page.getByRole("radio").elements()).toHaveLength(0);
  await page.getByRole("button", { name: "Send to Claude" }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Send these Career details to Claude?",
  });
  await expect
    .element(confirmation)
    .toHaveTextContent(
      /Claude \(claude\.example\).*Contact details: Not shared/,
    );
  expect(sends).toHaveLength(0);
  answers.push(() => Promise.reject(new TypeError("network")));
  const confirm = confirmation.getByRole("button", { name: "Send to Claude" });
  await confirm.click();
  await expect.element(confirmation.getByRole("alert")).toBeVisible();
  await confirm.click();
  await expect.element(page.getByText("Sent to Claude.")).toBeVisible();
  expect(sends).toHaveLength(2);
  expect(sends[1]).toEqual(sends[0]);
  expect(sends[0]).toMatchObject({ appId: "claude", revision: 4, selection });
});

it("asks for the latest details when the workspace changed", async () => {
  connections = list([app("Claude")]);
  const onChanged = vi.fn();
  await render(<Panel onChanged={onChanged} />);
  await page.getByRole("button", { name: "Send to Claude" }).click();
  answers.push(() =>
    Response.json({ code: "conflict", message: "Changed." }, { status: 409 }),
  );
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Send to Claude" })
    .click();
  await expect
    .element(page.getByRole("alertdialog").getByRole("alert"))
    .toHaveTextContent("Changed.");
  expect(onChanged).toHaveBeenCalledOnce();
});

it("explains how an app with resume reviews only can gain Career details, and how to start without sharing", async () => {
  connections = list([app("ChatGPT", REVIEW_SCOPES)]);
  const screen = await render(<Panel />);
  await expect
    .element(page.getByText(/ChatGPT can use resume reviews only/))
    .toBeVisible();
  await screen.unmount();
  connections = list([app("Claude")]);
  await render(<Panel shared={false} />);
  await expect
    .element(page.getByText(/Get the Career details guide/))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: /^Send/ }))
    .not.toBeInTheDocument();
});

it("approves Career details only when the user selects it", async () => {
  const bodies: { accept: boolean; scope?: string }[] = [];
  vi.mocked(window.fetch).mockImplementation(async (_, init) => {
    bodies.push(JSON.parse(init!.body as string));
    return Response.json({}, { status: 500 });
  });
  const scopes = Object.keys(AGENT_SCOPES) as AgentScope[];
  await render(
    <AgentConsent
      query={new URLSearchParams({
        scope: [...scopes, "offline_access"].join(" "),
      }).toString()}
      pending={{
        email: "ana@example.com",
        agent: {
          name: "Claude",
          clientHost: "claude.example",
          redirectHost: "claude.example",
          local: false,
          scopes,
        },
      }}
    />,
  );
  const reviews = page.getByRole("checkbox", { name: "Resume reviews" });
  const career = page.getByRole("checkbox", { name: "Career details" });
  const allow = page.getByRole("button", { name: "Allow" });
  await expect.element(reviews).toBeChecked();
  await expect.element(career).not.toBeChecked();
  await allow.click();
  await expect.element(page.getByText(/could not be sent/)).toBeVisible();
  expect(bodies[0].scope).toBe("review:read review:propose offline_access");
  await career.click();
  await allow.click();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1].scope).toBe([...scopes, "offline_access"].join(" "));
  await reviews.click();
  await career.click();
  await expect.element(allow).toBeDisabled();
});
