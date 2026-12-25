import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { ResumeReviewDialog } from "@/components/career/resume-review-dialog";
import { useResumeReview } from "@/hooks/output/use-resume-review";
import { CareerController } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import {
  LivePreview,
  ReviewPdfBlocked,
  type SavedPreview,
} from "@/stores/output/live-preview";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

function harness() {
  const { document, resume } = resumeReviewWorkspace();
  const controller = new CareerController();
  const head: CareerHead = {
    workspaceId: "test",
    generation: 1,
    revision: 42,
    document,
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
  const onIssue = vi.fn();
  const screen = () => render(<Harness />);
  function Harness() {
    const review = useResumeReview(controller, preview, false);
    return (
      <>
        <button onClick={() => review.open(resume.id)}>Open review</button>
        <ResumeReviewDialog review={review} onIssue={onIssue} />
      </>
    );
  }
  function advance(next: CareerHead) {
    state.head = next;
    for (const listener of listeners) listener();
  }
  return { head, screen, requests, onIssue, advance };
}

it("keeps profile opt-in unchecked, previews and deselects shared entries, and offers the JSON-only clipboard fallback", async () => {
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
    name: "Review with your AI",
    exact: true,
  });
  const profile = dialog.getByRole("checkbox", {
    name: "Include profile and contact information in JSON",
  });
  await expect.element(profile).not.toBeChecked();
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
  await profile.click();
  await dialog
    .getByRole("button", {
      name: "Profile and contact information",
      exact: true,
    })
    .click();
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
  await dialog.getByRole("button", { name: "Go to issue" }).click();
  expect(onIssue).toHaveBeenCalledWith(target);
});

it("issues a new selection context only when the shared records or profile choice change", async () => {
  const { screen, requests } = harness();
  requests.mockRejectedValue(new Error("compiler unavailable"));
  const copied = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await screen();
  await page.getByRole("button", { name: "Open review" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Review with your AI",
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
    name: "Review with your AI",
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
    .element(dialog.getByText("This review is no longer available"))
    .toBeVisible();
  await expect
    .element(dialog.getByRole("button", { name: /^Download/ }))
    .not.toBeInTheDocument();
});
