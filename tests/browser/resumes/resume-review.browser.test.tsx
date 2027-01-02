import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import {
  ReviewSendPanel,
  ReviewSharePanel,
} from "@/components/career/resume-review-panels";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import { useResumeReview } from "@/hooks/output/use-resume-review";
import { useReleases } from "@/hooks/releases/use-releases";
import { pageMapWorker, readPageMap } from "@/lib/output/page-map";
import type { AccountSession } from "@/stores/account/session";
import { CareerController } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import {
  LivePreview,
  ReviewPdfBlocked,
  type SavedPreview,
} from "@/stores/output/live-preview";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import {
  type AgentConnections,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";
import type { ReviewLinkSummary } from "@/types-and-constants/releases";

vi.mock("@/lib/output/page-map", { spy: true });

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

function harness({ account = false } = {}) {
  const { document, resume } = resumeReviewWorkspace();
  const controller = new CareerController();
  const head: CareerHead = {
    workspaceId: "test",
    generation: 1,
    revision: 42,
    document,
    ...(account && { collectionId: "collection" }),
  };
  const state = { ...controller.getSnapshot(), head };
  const listeners = new Set<() => void>();
  vi.spyOn(controller, "getSnapshot").mockImplementation(() => state);
  vi.spyOn(controller, "subscribe").mockImplementation((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  });
  const preview = new LivePreview();
  const requests = vi.spyOn(preview, "requestReviewPdf");
  const trials = vi
    .spyOn(preview, "requestTrial")
    .mockRejectedValue(new Error("no compiler"));
  const onIssue = vi.fn();
  const onSignIn = vi.fn();
  const onSuggestions = vi.fn();
  const screen = () => render(<Harness />);
  function Harness() {
    const [flow, setFlow] = useState(1);
    const releases = useReleases({ session: account ? session : undefined });
    const agents = useAgentReviews({
      session: account ? session : undefined,
    });
    const review = useResumeReview(
      controller,
      preview,
      account,
      releases?.store,
      agents?.store,
    );
    return (
      <>
        <button onClick={() => review.open(resume.id, flow)}>
          Open review
        </button>
        {/* Both sharing steps at once; the workspace tests cover their order. */}
        <Dialog open={review.view.kind !== "closed"}>
          <DialogContent className="max-h-dvh overflow-y-auto">
            <DialogTitle>Review a resume with AI</DialogTitle>
            <button onClick={review.close}>Set aside</button>
            <button onClick={() => setFlow(flow + 1)}>New review</button>
            <ReviewSharePanel
              review={review}
              linkOption={account}
              onIssue={onIssue}
              onRestart={() => review.open(resume.id, flow)}
            />
            <ReviewSendPanel
              review={review}
              releases={releases}
              agents={agents}
              onSuggestions={onSuggestions}
              onIssue={onIssue}
              onSignIn={account ? undefined : onSignIn}
              onChangeSetup={() => {}}
              onRestart={() => review.open(resume.id, flow)}
            />
          </DialogContent>
        </Dialog>
      </>
    );
  }
  function advance(next: CareerHead) {
    state.head = next;
    for (const listener of listeners) listener();
  }
  return {
    head,
    screen,
    requests,
    trials,
    onIssue,
    onSignIn,
    onSuggestions,
    advance,
  };
}

it("includes profile information until it is cleared, previews and deselects shared entries, and offers the JSON-only clipboard fallback", async () => {
  const { screen, requests, onIssue } = harness();
  const target = {
    destination: "resume-wording/software_engineer",
    fieldId: "experience",
  };
  requests.mockRejectedValue(
    new ReviewPdfBlocked([
      {
        id: "heading",
        code: "missing-heading",
        recordId: "experience",
        message: "Add the Experience heading.",
        target,
      },
    ]),
  );
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
    new Error("blocked"),
  );
  await screen();
  await page.getByRole("button", { name: "Open review" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
  const profile = dialog.getByRole("checkbox", {
    name: "Include profile and contact information in JSON",
  });
  await expect.element(profile).toBeChecked();
  await expect
    .element(dialog.getByRole("button", { name: "Download JSON only" }))
    .toBeEnabled();
  await dialog
    .getByRole("button", { name: /Additional Career details/ })
    .click();
  await dialog
    .getByRole("button", { name: "Select all in Projects", exact: true })
    .click();
  await dialog.getByRole("button", { name: "What you’re sharing" }).click();
  await dialog
    .getByRole("button", { name: "Projects · Release dashboard", exact: true })
    .click();
  await expect
    .element(dialog.getByText(/https:\/\/example\.org\/release-dashboard/))
    .toBeVisible();
  await dialog
    .getByRole("button", { name: "Deselect Release dashboard", exact: true })
    .click();
  await expect
    .element(
      dialog.getByRole("button", {
        name: "Projects · Release dashboard",
        exact: true,
      }),
    )
    .not.toBeInTheDocument();
  const shared = dialog.getByRole("button", {
    name: "Profile and contact information",
    exact: true,
  });
  await profile.click();
  await expect.element(shared).not.toBeInTheDocument();
  await profile.click();
  await shared.click();
  await expect
    .element(dialog.getByText(/alex\.morgan@example\.org/))
    .toBeVisible();
  await dialog
    .getByRole("button", { name: "Copy review instructions" })
    .click();
  await expect.element(dialog.getByText(/Clipboard unavailable/)).toBeVisible();
  const instructions = dialog.getByRole("textbox", {
    name: "Review instructions",
    exact: true,
  });
  expect((instructions.element() as HTMLTextAreaElement).value).toContain(
    "Do not claim to have inspected a PDF.",
  );
  await dialog.getByRole("button", { name: "Go to issue" }).first().click();
  expect(onIssue).toHaveBeenCalledWith(target);
});

it("issues a new selection context only when the shared records or profile choice change", async () => {
  const { screen, requests } = harness();
  requests.mockRejectedValue(new Error("compiler unavailable"));
  const copied = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await screen();
  await page.getByRole("button", { name: "Open review" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
  const context = async () => {
    const calls = copied.mock.calls.length;
    await dialog
      .getByRole("button", { name: /Copy review instructions|Copied/ })
      .click();
    await expect.poll(() => copied.mock.calls.length).toBe(calls + 1);
    return copied.mock.calls
      .at(-1)![0]
      .match(/"selectionContextId": "([^"]+)"/)![1];
  };
  const first = await context();
  expect(await context()).toBe(first);
  await dialog
    .getByRole("checkbox", {
      name: "Include profile and contact information in JSON",
    })
    .click();
  const profile = await context();
  await dialog
    .getByRole("button", { name: /Additional Career details/ })
    .click();
  await dialog
    .getByRole("button", { name: "Select all in Projects", exact: true })
    .click();
  expect(new Set([first, profile, await context()]).size).toBe(3);
});

it("aborts a preparing review on deletion and ignores a late result even after Undo", async () => {
  const { head, screen, requests, advance } = harness();
  const pending = Promise.withResolvers<SavedPreview>();
  requests.mockReturnValue(pending.promise);
  await screen();
  await page.getByRole("button", { name: "Open review" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
  await expect.element(dialog.getByText("Preparing saved PDF…")).toBeVisible();
  const current = structuredClone(head);
  current.revision++;
  current.document.sections[0].entries = [];
  advance(current);
  advance({ ...head, revision: current.revision + 1 });
  const signal = requests.mock.calls[0][3];
  expect(signal.aborted).toBe(true);
  pending.resolve({
    url: "blob:late",
    key: "late",
    tag: { resumeId: "software_engineer", generation: 1, fingerprint: "late" },
    bytes: new Uint8Array([37, 80, 68, 70]),
    revision: 42,
    kind: "saved",
    fileName: "late.pdf",
    resumeName: "Software Engineer",
    targetPages: 2,
    trigger: "editor-open",
    language: "en-US",
    template: "yabuki-reference@2.0.0",
  });
  await expect
    .element(dialog.getByText("This review is no longer available").first())
    .toBeVisible();
  await expect
    .element(dialog.getByRole("button", { name: /^Download/ }))
    .not.toBeInTheDocument();
});

const ready: SavedPreview = {
  url: "blob:ready",
  key: "ready",
  tag: {
    resumeId: "software_engineer",
    generation: 1,
    fingerprint: "sha256:f",
  },
  bytes: new Uint8Array([37, 80, 68, 70]),
  revision: 42,
  kind: "saved",
  fileName: "resume.pdf",
  resumeName: "Software Engineer",
  targetPages: 2,
  trigger: "editor-open",
  language: "en-US",
  template: "yabuki-reference@2.0.0",
};

/** Measure every PDF as one page, without reading it. */
function measured() {
  vi.mocked(pageMapWorker).mockResolvedValue({ destroy() {} } as never);
  vi.mocked(readPageMap).mockResolvedValue({ spaceLeftMm: [12], sections: [] });
}

async function openLayoutReview(test: ReturnType<typeof harness>) {
  measured();
  test.requests.mockResolvedValue(ready);
  await test.screen();
  await page.getByRole("button", { name: "Open review" }).click();
  return page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
}

it("shows test progress, holds the files until it ends, and keeps results when Layout returns", async () => {
  const test = harness();
  const gate = Promise.withResolvers<Uint8Array>();
  test.trials
    .mockResolvedValueOnce(ready.bytes)
    .mockReturnValueOnce(gate.promise)
    .mockResolvedValue(ready.bytes);
  const dialog = await openLayoutReview(test);
  await expect
    .element(dialog.getByText(/Testing layout changes…/))
    .toHaveTextContent(/1 of \d+/);
  const download = dialog.getByRole("button", { name: "Download JSON" });
  await expect.element(download).not.toBeInTheDocument();
  // Without Layout, the other areas need no results.
  const layout = dialog.getByRole("checkbox", { name: "Layout", exact: true });
  await layout.click();
  await expect.element(download).toBeEnabled();
  await layout.click();
  await expect.element(download).not.toBeInTheDocument();
  gate.resolve(ready.bytes);
  await expect.element(download).toBeEnabled();
  const calls = test.trials.mock.calls.length;
  expect(calls).toBeGreaterThan(2);
  await layout.click();
  await layout.click();
  await expect.element(download).toBeEnabled();
  expect(test.trials).toHaveBeenCalledTimes(calls);
});

it("continues with the finished tests after the time limit and cancels the rest on close", async () => {
  const limit = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  const test = harness();
  test.trials
    .mockResolvedValueOnce(ready.bytes)
    .mockReturnValue(new Promise(() => {}));
  const dialog = await openLayoutReview(test);
  await expect
    .element(dialog.getByText(/Testing layout changes…/))
    .toHaveTextContent(/1 of \d+/);
  limit.abort();
  await expect
    .element(dialog.getByRole("button", { name: "Download JSON" }))
    .toBeEnabled();
  expect(test.trials).toHaveBeenCalledTimes(2);
});

it("cancels running tests when the review closes", async () => {
  const test = harness();
  test.trials.mockReturnValue(new Promise(() => {}));
  const dialog = await openLayoutReview(test);
  await expect
    .element(dialog.getByText(/Testing layout changes…/))
    .toBeVisible();
  await dialog.getByRole("button", { name: "Set aside" }).click();
  expect(test.trials.mock.calls[0][3].aborted).toBe(true);
  expect(test.trials).toHaveBeenCalledOnce();
});

it("hands over the review without results when every test fails", async () => {
  const test = harness();
  const dialog = await openLayoutReview(test);
  await expect
    .element(dialog.getByRole("button", { name: "Download JSON" }))
    .toBeEnabled();
});

/** In-memory account server for review links, without the connector. */
function linkServer() {
  let links: ReviewLinkSummary[] = [];
  const server = {
    creates: [] as FormData[],
    offline: false,
    /** Store the next create but lose its answer. */
    loseAnswer: false,
    end: () => {
      links = [];
    },
  };
  const receipts = new Map<string, string>();
  vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    if (server.offline) throw new TypeError("network");
    if (String(input).includes("/agent-reviews"))
      return Response.json({ connectorUrl: null, apps: [], reviews: [] });
    const list = () => ({
      links: [],
      shares: [],
      reviewLinks: links,
      usage: { links: 0, bytes: 0, shares: 0 },
    });
    if (init?.method === "DELETE") {
      links = links.filter(({ id }) => !String(input).endsWith(id));
      return Response.json(list());
    }
    if (init?.method !== "POST") return Response.json(list());
    const form = init.body as FormData;
    server.creates.push(form);
    const { operationId } = JSON.parse(form.get("metadata") as string);
    const replayed = receipts.has(operationId);
    if (!replayed) {
      const id = `link${server.creates.length}`;
      receipts.set(operationId, id);
      links = [
        ...links,
        {
          id,
          token: `token-${id}`,
          resumeId: "software_engineer",
          resumeName: "Software Engineer",
          revision: 42,
          pdfBytes: form.has("pdf") ? 4 : null,
          reviewBytes: 10,
          createdAt: "2026-12-26T00:00:00.000Z",
          expiresAt: "2026-12-27T00:00:00.000Z",
        },
      ];
    }
    if (server.loseAnswer) {
      server.loseAnswer = false;
      throw new TypeError("network");
    }
    const id = receipts.get(operationId)!;
    return Response.json({
      list: list(),
      linkId: links.some((link) => link.id === id) ? id : null,
      replayed,
    });
  });
  return server;
}

async function openAccountReview() {
  const test = harness({ account: true });
  test.requests.mockResolvedValue(ready);
  const server = linkServer();
  const copied = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await test.screen();
  await page.getByRole("button", { name: "Open review" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
  const confirmation = page.getByRole("alertdialog", {
    name: "Create a review link?",
  });
  return {
    ...test,
    server,
    copied,
    dialog,
    confirmation,
    copy: dialog.getByRole("button", { name: "Copy prompt with review link" }),
    create: confirmation.getByRole("button", {
      name: "Create link and copy prompt",
    }),
  };
}

it("offers guests every file action and explains that a review link needs sign-in", async () => {
  const { screen, requests, onSignIn } = harness();
  requests.mockResolvedValue(ready);
  const request = vi.spyOn(window, "fetch");
  await screen();
  await page.getByRole("button", { name: "Open review" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
  for (const name of [
    "Download PDF",
    "Download JSON",
    "Copy review instructions",
  ])
    await expect.element(dialog.getByRole("button", { name })).toBeEnabled();
  await expect
    .element(dialog.getByRole("button", { name: /review link/ }))
    .not.toBeInTheDocument();
  await expect
    .element(
      dialog.getByText(/does not move the resumes saved in this browser/),
    )
    .toBeVisible();
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect(onSignIn).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
});

it("sends nothing before confirmation, then reuses the link until the choices change", async () => {
  const { server, copied, dialog, confirmation, copy, create } =
    await openAccountReview();
  await dialog
    .getByRole("button", { name: /Additional Career details/ })
    .click();
  await dialog.getByRole("button", { name: /Projects · 0 selected/ }).click();
  await dialog
    .getByRole("checkbox", { name: "Release dashboard", exact: true })
    .click();
  await copy.click();
  await expect.element(confirmation).toHaveTextContent(/24 hours/);
  await expect
    .element(confirmation)
    .toHaveTextContent(/alex\.morgan@example\.org/);
  await expect.element(confirmation).toHaveTextContent(/Release dashboard/);
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect.element(confirmation).not.toBeInTheDocument();
  expect(server.creates).toHaveLength(0);
  expect(copied).not.toHaveBeenCalled();

  await copy.click();
  await create.click();
  await expect.element(dialog.getByText(/Prompt copied/)).toBeVisible();
  const prompt = copied.mock.calls[0][0];
  expect(prompt).toContain(`${location.origin}/review/token-link1/review.json`);
  expect(prompt).toContain(`${location.origin}/review/token-link1/resume.pdf`);
  const shared = await (server.creates[0].get("review") as Blob).text();
  expect(prompt).toContain(JSON.parse(shared).review.selectionContextId);

  await copy.click();
  await expect.poll(() => copied.mock.calls.length).toBe(2);
  expect(copied.mock.calls[1][0]).toBe(prompt);
  expect(server.creates).toHaveLength(1);

  await dialog
    .getByRole("checkbox", {
      name: "Include profile and contact information in JSON",
    })
    .click();
  await copy.click();
  await expect.element(confirmation).toBeVisible();
  expect(server.creates).toHaveLength(1);
  await create.click();
  await expect.poll(() => server.creates.length).toBe(2);
  await expect
    .element(dialog.getByRole("button", { name: "Revoke" }).nth(1))
    .toBeVisible();
});

it("copies nothing when an earlier link ended or cannot be checked", async () => {
  const { server, copied, dialog, confirmation, copy, create } =
    await openAccountReview();
  await copy.click();
  await create.click();
  await expect.poll(() => copied.mock.calls.length).toBe(1);

  server.offline = true;
  await copy.click();
  await expect
    .element(dialog.getByText("The review link could not be checked"))
    .toBeVisible();
  server.offline = false;
  server.end();
  await dialog.getByRole("button", { name: "Retry" }).click();
  await expect
    .element(confirmation.getByText("The review link ended"))
    .toBeVisible();
  expect(copied).toHaveBeenCalledTimes(1);
  expect(server.creates).toHaveLength(1);
  await create.click();
  await expect.poll(() => copied.mock.calls.length).toBe(2);
  expect(copied.mock.calls[1][0]).toContain("/review/token-link2");
});

it("checks an unanswered create, and asks again when its link ended meanwhile", async () => {
  const { server, copied, confirmation, copy, create } =
    await openAccountReview();
  server.loseAnswer = true;
  await copy.click();
  await create.click();
  await expect
    .element(confirmation.getByText("The review link is unconfirmed"))
    .toBeVisible();
  server.end();
  await confirmation.getByRole("button", { name: "Retry" }).click();
  await expect
    .element(confirmation.getByText("The review link ended"))
    .toBeVisible();
  expect(copied).not.toHaveBeenCalled();
  const operation = (index: number) =>
    JSON.parse(server.creates[index].get("metadata") as string).operationId;
  expect(operation(1)).toBe(operation(0));
  await create.click();
  await expect.poll(() => copied.mock.calls.length).toBe(1);
  expect(operation(2)).not.toBe(operation(0));
});

it("offers the prompt for manual copying and revokes the link", async () => {
  const { copied, dialog, copy, create } = await openAccountReview();
  copied.mockRejectedValue(new Error("blocked"));
  await copy.click();
  await create.click();
  const prompt = dialog.getByRole("textbox", {
    name: "Prompt with review link",
  });
  await expect.element(prompt).toBeVisible();
  expect((prompt.element() as HTMLTextAreaElement).value).toContain(
    "/review/token-link1",
  );
  await dialog.getByRole("button", { name: "Revoke" }).click();
  await page
    .getByRole("alertdialog", { name: "Revoke this review link?" })
    .getByRole("button", { name: "Revoke link" })
    .click();
  await expect
    .element(dialog.getByRole("region", { name: "Active review links" }))
    .not.toBeInTheDocument();
});

/** A two-page document small enough to count without the compiler. */
const twoPages = new TextEncoder().encode(
  `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2/MediaBox[0 0 9 9]>>endobj
3 0 obj<</Type/Page/Parent 2 0 R>>endobj
4 0 obj<</Type/Page/Parent 2 0 R>>endobj
trailer<</Root 1 0 R/Size 5>>
%%EOF`,
);

async function openReview(test: ReturnType<typeof harness>) {
  const copied = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await test.screen();
  await page.getByRole("button", { name: "Open review" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
  const instructions = dialog.getByRole("button", {
    name: "Copy review instructions",
  });
  return {
    dialog,
    instructions,
    area: (name: string) => dialog.getByRole("checkbox", { name, exact: true }),
    goal: (name: string) => dialog.getByRole("radio", { name }),
    maximum: dialog.getByRole("textbox", { name: "Maximum pages" }),
    prompt: async () => {
      const calls = copied.mock.calls.length;
      await instructions.click();
      await expect.poll(() => copied.mock.calls.length).toBe(calls + 1);
      return copied.mock.calls.at(-1)![0];
    },
  };
}

const contextOf = (prompt: string) =>
  prompt.match(/"selectionContextId": "([^"]+)"/)![1];

it("adapts the prompt to the chosen areas and page goal and hands nothing over while they are incomplete", async () => {
  const test = harness();
  test.requests.mockResolvedValue({ ...ready, bytes: twoPages });
  const { dialog, instructions, area, goal, maximum, prompt } =
    await openReview(test);
  for (const name of ["Wording", "Content & order", "Layout"])
    await expect.element(area(name)).toBeChecked();
  await expect.element(goal("No page limit")).toBeChecked();
  await expect.element(dialog.getByText("Currently 2 pages")).toBeVisible();
  const first = await prompt();
  expect(first).toContain("The saved PDF has 2 pages. I have no page limit.");

  await goal("Maximum number of pages").click();
  await expect.element(maximum).toHaveValue("2");
  await maximum.fill("14");
  const limited = await prompt();
  expect(limited).toContain("Aim for at most 14 pages.");
  expect(contextOf(limited)).toBe(contextOf(first));
  for (const invalid of ["", "0", "1.5"]) {
    await maximum.fill(invalid);
    await expect.element(maximum).toHaveAttribute("aria-invalid", "true");
    await expect.element(instructions).not.toBeInTheDocument();
  }

  // The goal applies only while Layout is reviewed.
  await area("Layout").click();
  await expect.element(maximum).not.toBeInTheDocument();
  const text = await prompt();
  expect(contextOf(text)).not.toBe(contextOf(first));
  expect(text).not.toContain("**Page count**");

  await area("Wording").click();
  await area("Content & order").click();
  await expect
    .element(dialog.getByText("Choose at least one area.").first())
    .toBeVisible();
  await expect
    .element(dialog.getByRole("button", { name: /^(Download|Copy)/ }))
    .not.toBeInTheDocument();

  await area("Layout").click();
  await maximum.fill("1");
  await expect
    .element(dialog.getByRole("checkbox", { name: /Include profile/ }))
    .not.toBeInTheDocument();
  await expect
    .element(dialog.getByRole("button", { name: /Additional Career details/ }))
    .not.toBeInTheDocument();
  const layout = await prompt();
  expect(layout).toContain("Aim for at most 1 page.");
  expect(layout).not.toMatch(/job posting|target role/i);
});

it("needs the PDF for Layout, continues without it, and restores Layout after a retry", async () => {
  const test = harness();
  test.requests.mockRejectedValueOnce(new Error("compiler unavailable"));
  test.requests.mockRejectedValueOnce(new Error("compiler unavailable"));
  test.requests.mockResolvedValue(ready);
  const { dialog, instructions, area, prompt } = await openReview(test);
  const retry = dialog.getByRole("button", { name: "Retry PDF" }).first();
  await expect.element(area("Layout")).toBeDisabled();
  await expect.element(area("Layout")).not.toBeChecked();
  expect(await prompt()).toContain(
    "Use only these proposal operations: customize, useCareerWording, include, exclude, move.",
  );

  await area("Wording").click();
  await area("Content & order").click();
  await expect.element(instructions).not.toBeInTheDocument();
  await expect
    .element(dialog.getByText(/Layout needs the saved PDF/).first())
    .toBeVisible();
  await retry.click();
  await expect.poll(() => test.requests.mock.calls.length).toBe(2);
  await expect.element(retry).toBeVisible();
  await expect.element(instructions).not.toBeInTheDocument();
  await retry.click();
  await expect.element(area("Layout")).toBeChecked();
  // This PDF cannot be counted, which must not stop the review.
  expect(await prompt()).toContain("Count the pages of the saved PDF");
});

it("keeps areas, goal and sharing choices when the review is set aside, and resets them for a new one", async () => {
  const test = harness();
  test.requests.mockResolvedValue(ready);
  const { dialog, area, goal } = await openReview(test);
  const profile = dialog.getByRole("checkbox", { name: /Include profile/ });
  const details = dialog.getByRole("button", {
    name: /Additional Career details/,
  });
  await area("Wording").click();
  await goal("Keep current page count").click();
  await profile.click();
  await details.click();
  await dialog
    .getByRole("button", { name: "Select all in Projects", exact: true })
    .click();
  const reopen = async () => {
    await dialog.getByRole("button", { name: "Set aside" }).click();
    await page.getByRole("button", { name: "Open review" }).click();
  };
  await reopen();
  await expect.element(area("Wording")).not.toBeChecked();
  await expect.element(goal("Keep current page count")).toBeChecked();
  await expect.element(profile).not.toBeChecked();
  await expect.element(details).toHaveTextContent(/[1-9]\d* selected/);

  await dialog.getByRole("button", { name: "New review" }).click();
  await reopen();
  await expect.element(area("Wording")).toBeChecked();
  await expect.element(goal("No page limit")).toBeChecked();
  await expect.element(profile).toBeChecked();
  await expect.element(details).toHaveTextContent(/· 0 selected/);
});

it("reuses a link when only the goal changes and asks again when the areas do", async () => {
  const { server, copied, dialog, confirmation, copy, create } =
    await openAccountReview();
  await copy.click();
  await expect
    .element(confirmation)
    .toHaveTextContent(/Wording, Content & order, Layout/);
  await create.click();
  await expect.poll(() => copied.mock.calls.length).toBe(1);
  await dialog.getByRole("radio", { name: "Keep current page count" }).click();
  await copy.click();
  await expect.poll(() => copied.mock.calls.length).toBe(2);
  expect(copied.mock.calls[1][0]).toContain("/review/token-link1");
  expect(copied.mock.calls[1][0]).toContain("without going over");
  await dialog.getByRole("checkbox", { name: "Wording", exact: true }).click();
  await copy.click();
  await expect.element(confirmation).toBeVisible();
  expect(server.creates).toHaveLength(1);
});

const scopes = Object.keys(REVIEW_SCOPES) as (keyof typeof REVIEW_SCOPES)[];

/** In-memory account server for connected apps. */
function agentServer(names = ["ChatGPT", "Claude"]) {
  const connections: AgentConnections = {
    connectorUrl: "https://verso.example/api/mcp",
    apps: names.map((name) => ({
      id: name.toLowerCase(),
      name,
      host: `${name.toLowerCase()}.example`,
      scopes,
      connectedAt: "2026-12-27T00:00:00.000Z",
      lastUsedAt: null,
      needsReconnect: false,
    })),
    reviews: [],
    careerShares: [],
    careerProposals: [],
  };
  const server = {
    connections,
    sends: [] as FormData[],
    /** Store the next send but lose its answer. */
    loseAnswer: false,
  };
  const receipts = new Map<string, string>();
  vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    if (!String(input).includes("/agent-reviews"))
      return Response.json({
        links: [],
        shares: [],
        reviewLinks: [],
        usage: { links: 0, bytes: 0, shares: 0 },
      });
    if (init?.method !== "POST") return Response.json(connections);
    const form = init.body as FormData;
    server.sends.push(form);
    const { operationId, appId } = JSON.parse(form.get("metadata") as string);
    const replayed = receipts.has(operationId);
    if (!replayed) {
      const id = `sent${server.sends.length}`;
      receipts.set(operationId, id);
      const json = JSON.parse(await (form.get("review") as Blob).text());
      connections.reviews = [
        ...connections.reviews,
        {
          id,
          reviewId: json.review.id,
          appName: connections.apps.find((app) => app.id === appId)!.name,
          resumeId: "software_engineer",
          resumeName: "Software Engineer",
          workspaceId: "test",
          generation: 1,
          revision: 42,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          proposal: null,
        },
      ];
    }
    if (server.loseAnswer) {
      server.loseAnswer = false;
      throw new TypeError("network");
    }
    return Response.json({
      connections,
      sentId: receipts.get(operationId),
      replayed,
    });
  });
  return server;
}

const sendDialog = (name: string) =>
  page.getByRole("alertdialog", { name: `Send this review to ${name}?` });
const metadata = (form: FormData) =>
  JSON.parse(form.get("metadata") as string) as {
    operationId: string;
    appId: string;
    goal: object;
    pdf: { pages: string[]; images: object[] } | null;
  };

it("sends page images to the chosen app only after confirmation, then offers the message to start it", async () => {
  const test = harness({ account: true });
  test.requests.mockResolvedValue({ ...ready, bytes: twoPages });
  const server = agentServer();
  const { dialog, goal } = await openReview(test);
  await goal("Keep current page count").click();
  await dialog.getByRole("radio", { name: "Claude (claude.example)" }).click();
  await dialog.getByRole("button", { name: "Send to Claude" }).click();
  const confirmation = sendDialog("Claude");
  for (const text of [
    "Claude (claude.example)",
    "Keep current page count",
    "Images of the saved pages and review JSON",
    "alex.morgan@example.org",
    "24 hours",
  ])
    await expect.element(confirmation).toHaveTextContent(text);
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect.element(confirmation).not.toBeInTheDocument();
  expect(server.sends).toHaveLength(0);

  await dialog.getByRole("button", { name: "Send to Claude" }).click();
  await confirmation.getByRole("button", { name: "Send to Claude" }).click();
  await expect.element(dialog.getByText("Sent to Claude.")).toBeVisible();
  const [form] = server.sends;
  expect(metadata(form)).toMatchObject({
    appId: "claude",
    goal: { kind: "keep" },
  });
  const { pages: digests, images } = metadata(form).pdf!;
  expect(images).toEqual(
    [1, 2].flatMap((page) =>
      ["page", "top", "bottom"].map((kind) => ({ kind, page })),
    ),
  );
  expect(digests).toHaveLength(6);
  const pages = form.getAll("page") as Blob[];
  expect(pages).toHaveLength(6);
  const [whole, half] = await Promise.all(
    pages.slice(0, 2).map((page) => createImageBitmap(page)),
  );
  expect(whole.width).toBe(1000);
  expect(half.width).toBe(1400);
  expect(half.height).toBeLessThan(half.width);
  await expect
    .element(
      dialog.getByText(/Use Verso to review my resume\. Open review v2-/),
    )
    .toBeVisible();
  await expect
    .element(dialog.getByRole("button", { name: "Send again to Claude" }))
    .toBeVisible();
});

it("warns before sending to an app that lost its access, without blocking it", async () => {
  const test = harness({ account: true });
  test.requests.mockResolvedValue({ ...ready, bytes: twoPages });
  const server = agentServer();
  server.connections.apps[0].needsReconnect = true;
  const { dialog } = await openReview(test);
  const hint = dialog.getByText(/Reconnect Verso in ChatGPT’s own settings/);
  await expect.element(hint).toBeVisible();
  await expect
    .element(dialog.getByRole("button", { name: "Send to ChatGPT" }))
    .toBeVisible();
  await dialog.getByRole("radio", { name: "Claude (claude.example)" }).click();
  await expect.element(hint).not.toBeInTheDocument();
});

it("checks an unanswered send with the same request before sending anything else", async () => {
  const test = harness({ account: true });
  test.requests.mockResolvedValue({ ...ready, bytes: twoPages });
  const server = agentServer(["ChatGPT"]);
  server.loseAnswer = true;
  const { dialog } = await openReview(test);
  await dialog.getByRole("button", { name: "Send to ChatGPT" }).click();
  const confirmation = sendDialog("ChatGPT");
  await confirmation.getByRole("button", { name: "Send to ChatGPT" }).click();
  await confirmation.getByRole("button", { name: "Retry" }).click();
  await expect.element(dialog.getByText("Sent to ChatGPT.")).toBeVisible();
  expect(server.sends).toHaveLength(2);
  expect(metadata(server.sends[1])).toEqual(metadata(server.sends[0]));
  expect(server.connections.reviews).toHaveLength(1);
});

it("explains how to connect when no app is connected, and opens suggestions that arrived", async () => {
  const test = harness({ account: true });
  test.requests.mockRejectedValue(new Error("compiler unavailable"));
  const server = agentServer([]);
  server.connections.reviews = [
    {
      id: "answered",
      reviewId: "v2-00000001",
      appName: "Claude",
      resumeId: "software_engineer",
      resumeName: "Software Engineer",
      workspaceId: "test",
      generation: 1,
      revision: 42,
      createdAt: "2026-12-27T00:00:00.000Z",
      expiresAt: "2026-12-28T00:00:00.000Z",
      proposal: {
        number: 2,
        edits: 3,
        receivedAt: "2026-12-27T01:00:00.000Z",
        keptUntil: "2027-01-03T01:00:00.000Z",
        handled: false,
      },
    },
  ];
  const { dialog } = await openReview(test);
  await dialog.getByRole("button", { name: "Add it manually" }).click();
  await expect
    .element(dialog.getByText("https://verso.example/api/mcp"))
    .toBeVisible();
  await expect
    .element(dialog.getByRole("button", { name: /^Send/ }))
    .not.toBeInTheDocument();
  await expect.element(dialog.getByText("3 suggestions")).toBeVisible();
  await dialog.getByRole("button", { name: "Review suggestions" }).click();
  expect(test.onSuggestions).toHaveBeenCalledWith(
    server.connections.reviews[0],
  );
});
