import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { knownAiApp } from "@/components/account/ai-app-icon";
import { AiPanel } from "@/components/account/ai-panel";
import { AiMenu } from "@/components/career/ai-menu";
import { useAgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import { useReleases } from "@/hooks/releases/use-releases";
import type { AccountSession } from "@/stores/account/session";
import { readySuggestions } from "@/stores/agent-reviews/agent-review-store";
import type {
  AgentConnections,
  AgentReviewSummary,
} from "@/types-and-constants/agent-review";
import type { ReleaseList } from "@/types-and-constants/releases";

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

const session: AccountSession = {
  kind: "authenticated",
  providers: { github: true, google: false },
  sessionId: "session",
  user: { id: "user", name: "Alex", email: "alex@example.test", image: null },
};

const waiting: AgentReviewSummary = {
  id: "sent",
  reviewId: "v2-00000001",
  appName: "Claude",
  resumeId: "software_engineer",
  resumeName: "Software Engineer",
  workspaceId: "test",
  generation: 1,
  revision: 42,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  proposal: null,
};
const answered: AgentReviewSummary = {
  ...waiting,
  proposal: {
    number: 1,
    edits: 4,
    receivedAt: new Date().toISOString(),
    keptUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    handled: false,
  },
};

const released: ReleaseList = {
  links: [],
  shares: [],
  reviewLinks: [],
  usage: { links: 0, bytes: 0, shares: 0 },
};

function harness(connections: AgentConnections, releaseList = released) {
  const server = { connections, deletes: [] as string[], refuse: false };
  const onArrival = vi.fn();
  const onSuggestions = vi.fn();
  const onOpen = vi.fn();
  const onSettings = vi.fn();
  vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    if (init?.method === "DELETE") {
      server.deletes.push(String(input));
      if (server.refuse)
        return Response.json(
          { code: "conflict", message: "Newer suggestions arrived." },
          { status: 409 },
        );
      server.connections = { ...server.connections, apps: [], reviews: [] };
    }
    return Response.json(
      String(input).includes("/releases") ? releaseList : server.connections,
    );
  });
  function Harness() {
    const agents = useAgentReviews({ session, onArrival })!;
    const releases = useReleases({ session });
    return (
      <>
        <button onClick={() => void agents.store.load({ supersede: true })}>
          Check
        </button>
        <AiMenu
          onCareer={vi.fn()}
          careerSuggestions={0}
          side="right"
          onReview={() => {}}
          suggestions={readySuggestions(agents.state.connections)}
          onSuggestions={onSuggestions}
          onSettings={onSettings}
        />
        <AiPanel
          session={session}
          agents={agents}
          releases={releases}
          onSuggestions={onOpen}
          onCareerSuggestions={vi.fn()}
        />
      </>
    );
  }
  return {
    server,
    onArrival,
    onSuggestions,
    onOpen,
    onSettings,
    screen: () => render(<Harness />),
  };
}

const connected = (reviews: AgentReviewSummary[]): AgentConnections => ({
  connectorUrl: "https://verso.example/api/mcp",
  apps: [
    {
      id: "app",
      name: "Claude",
      host: "claude.example",
      scopes: ["review:read", "review:propose"],
      connectedAt: "2026-12-27T00:00:00.000Z",
      lastUsedAt: null,
      needsReconnect: false,
    },
  ],
  reviews,
  careerShares: [],
  careerProposals: [],
});

it("marks the AI button when suggestions arrive and opens them from its menu", async () => {
  const { server, onArrival, onSuggestions, screen } = harness(
    connected([waiting]),
  );
  await screen();
  await expect
    .element(page.getByRole("button", { name: "AI", exact: true }))
    .toBeVisible();
  await expect
    .element(page.getByText("Waiting", { exact: true }))
    .toBeVisible();
  expect(onArrival).not.toHaveBeenCalled();
  server.connections = connected([answered]);
  await page.getByRole("button", { name: "Check" }).click();
  await page.getByRole("button", { name: "AI, suggestions ready" }).click();
  expect(onArrival).toHaveBeenCalledExactlyOnceWith(answered);
  await page
    .getByRole("menuitem", { name: /4 suggestions from Claude/ })
    .click();
  expect(onSuggestions).toHaveBeenCalledWith(answered);
});

it("stops marking suggestions once their changes are saved, but keeps them listed", async () => {
  const proposal = { ...answered.proposal!, handled: true };
  const { server, screen } = harness(connected([{ ...answered, proposal }]));
  await screen();
  await expect
    .element(page.getByRole("region", { name: "Sent reviews" }))
    .toHaveTextContent(/Changes saved.*4 suggestions · kept until/);
  await expect
    .element(page.getByRole("button", { name: "AI", exact: true }))
    .toBeVisible();
  // A corrected set is news again.
  server.connections = connected([
    { ...answered, proposal: { ...proposal, number: 2, handled: false } },
  ]);
  await page.getByRole("button", { name: "Check" }).click();
  await expect
    .element(page.getByRole("button", { name: "AI, suggestions ready" }))
    .toBeVisible();
});

it("says when an allowed app lost its access and how to restore it", async () => {
  const connections = connected([]);
  connections.apps[0].needsReconnect = true;
  const { screen } = harness(connections);
  await screen();
  const section = page.getByRole("region", { name: "Connected AI apps" });
  await expect.element(section.getByText("Needs reconnecting")).toBeVisible();
  await expect
    .element(section)
    .toHaveTextContent(/Reconnect Verso in Claude’s own settings/);
});

it("disconnects an app after confirmation", async () => {
  const { server, screen } = harness(connected([]));
  await screen();
  const section = page.getByRole("region", { name: "Connected AI apps" });
  await expect
    .element(section)
    .toHaveTextContent(/Identified by claude\.example/);
  await section.getByRole("button", { name: "Disconnect Claude" }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Disconnect Claude?",
  });
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  expect(server.deletes).toEqual([]);
  await section.getByRole("button", { name: "Disconnect Claude" }).click();
  await confirmation.getByRole("button", { name: "Disconnect" }).click();
  await expect
    .element(section.getByText("No AI apps are connected."))
    .toBeVisible();
  expect(server.deletes).toEqual(["/api/account/agent-apps/app"]);
});

it("names the suggestions it removes, so newer ones are kept and shown", async () => {
  const { server, screen } = harness(connected([answered]));
  server.refuse = true;
  await screen();
  const remove = async () => {
    await page
      .getByRole("region", { name: "Sent reviews" })
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await page
      .getByRole("alertdialog", { name: "Remove these suggestions?" })
      .getByRole("button", { name: "Remove" })
      .click();
  };
  await remove();
  await expect
    .element(page.getByRole("alert").getByText("Newer suggestions arrived."))
    .toBeVisible();
  expect(server.deletes).toEqual([
    "/api/account/agent-reviews/sent?proposal=1",
  ]);
  server.refuse = false;
  await remove();
  await expect.element(page.getByText("No sent reviews.")).toBeVisible();
});

it("opens Claude's form filled in, and copies the address for ChatGPT", async () => {
  const address = "https://verso.example/api/mcp";
  const { screen } = harness(connected([]));
  await screen();
  const claude = page.getByRole("link", { name: "Add to Claude" });
  await expect.element(claude).toBeVisible();
  const link = new URL((claude.element() as HTMLAnchorElement).href);
  expect(link.origin + link.pathname).toBe(
    "https://claude.ai/customize/connectors",
  );
  expect(Object.fromEntries(link.searchParams)).toEqual({
    modal: "add-custom-connector",
    connectorName: "Verso Resume",
    connectorUrl: address,
  });

  const chatgpt = page.getByRole("link", { name: "Open ChatGPT" });
  await expect
    .element(chatgpt)
    .toHaveAttribute("href", "https://chatgpt.com/plugins");
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  // Keep the test on this page; the component must not cancel the link itself.
  const cancelled: boolean[] = [];
  const stay = (event: MouseEvent) => {
    cancelled.push(event.defaultPrevented);
    event.preventDefault();
  };
  window.addEventListener("click", stay);
  try {
    await chatgpt.click();
    await expect.element(page.getByText("Address copied.")).toBeVisible();
    expect(write).toHaveBeenCalledExactlyOnceWith(address);

    // A refused copy opens the manual steps, where the address can be selected.
    const manual = page.getByRole("button", { name: "Add it manually" });
    await expect.element(manual).toHaveAttribute("aria-expanded", "false");
    write.mockRejectedValueOnce(new Error("Denied"));
    await chatgpt.click();
    await expect.element(manual).toHaveAttribute("aria-expanded", "true");
    await expect
      .element(page.getByText(/Copy the address below/))
      .toBeVisible();
    await expect
      .element(page.getByText(address, { exact: true }))
      .toBeVisible();
    expect(cancelled).toEqual([false, false]);
  } finally {
    window.removeEventListener("click", stay);
  }
});

it("recognizes apps by their verified host, not by a similar address", () => {
  expect(knownAiApp("claude.ai")).toBe("claude");
  expect(knownAiApp("auth.openai.com")).toBe("chatgpt");
  expect(knownAiApp("claude.ai.example.com")).toBeUndefined();
  expect(knownAiApp("notclaude.ai")).toBeUndefined();
});

it("opens received suggestions and the AI settings", async () => {
  const { onOpen, onSettings, screen } = harness(connected([answered]));
  await screen();
  await page
    .getByRole("region", { name: "Sent reviews" })
    .getByRole("button", { name: "Review suggestions" })
    .click();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(answered);
  await page.getByRole("button", { name: "AI, suggestions ready" }).click();
  await page.getByRole("menuitem", { name: "AI settings" }).click();
  expect(onSettings).toHaveBeenCalledOnce();
});

it("keeps review links manageable when the connector is off", async () => {
  const { server, screen } = harness(
    {
      connectorUrl: null,
      apps: [],
      reviews: [],
      careerShares: [],
      careerProposals: [],
    },
    {
      ...released,
      reviewLinks: [
        {
          id: "link",
          token: "t".repeat(43),
          resumeId: "software_engineer",
          resumeName: "Software Engineer",
          revision: 42,
          pdfBytes: null,
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        } as ReleaseList["reviewLinks"][number],
      ],
    },
  );
  await screen();
  await expect
    .element(page.getByText(/not turned on for this deployment/))
    .toBeVisible();
  await expect
    .element(page.getByRole("link", { name: "Add to Claude" }))
    .not.toBeInTheDocument();
  await expect
    .element(page.getByRole("region", { name: "Sent reviews" }))
    .not.toBeInTheDocument();
  await page
    .getByRole("listitem", { name: "Review link for Software Engineer" })
    .getByRole("button", { name: "Revoke" })
    .click();
  await page
    .getByRole("alertdialog", {
      name: "Revoke the review link for Software Engineer?",
    })
    .getByRole("button", { name: "Revoke link" })
    .click();
  await expect.poll(() => server.deletes).toHaveLength(1);
});

it("offers guests a way to sign in instead of connected apps", async () => {
  await render(
    <AiPanel
      session={{ kind: "guest", providers: { github: true, google: false } }}
      agents={null}
      releases={null}
      onSuggestions={() => {}}
      onCareerSuggestions={() => {}}
    />,
  );
  await expect
    .element(page.getByRole("button", { name: "Sign in" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Create an account" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("region", { name: "Connected AI apps" }))
    .not.toBeInTheDocument();
});
