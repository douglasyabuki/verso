import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import * as files from "@/lib/output/files";
import { readPageMap } from "@/lib/output/page-map";
import { CareerController } from "@/stores/career/controller";
import { openCareerStorage } from "@/stores/career/persistence";
import { LivePreview } from "@/stores/output/live-preview";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import { deleteLocalDatabase } from "@/tests/support/browser/career";
import type { ResumeReviewExport } from "@/types-and-constants/resume-review";

vi.mock("@/lib/output/files", { spy: true });
vi.mock("@/lib/output/page-map", { spy: true });

const controllers: CareerController[] = [];
const initialUrl = window.location.href;

afterEach(async () => {
  for (const controller of controllers)
    await expect.poll(() => controller.getSnapshot().saving).toBe(false);
  await cleanup();
  await page.viewport(414, 896);
  await Promise.all(controllers.map((controller) => controller.dispose()));
  controllers.length = 0;
  await deleteLocalDatabase();
  window.history.replaceState({}, "", initialUrl);
  vi.restoreAllMocks();
});

async function workspace({
  copies = 1,
  scope = "resume-overview/software_engineer",
  width = 1280,
} = {}) {
  await page.viewport(width, 900);
  const { document, resume } = resumeReviewWorkspace();
  resume.overrides.experience = "Experience";
  for (let index = 1; index < copies; index++)
    document.resumes.unshift({
      ...structuredClone(resume),
      id: `copy_${index}`,
      name: `Copy ${index}`,
    });
  if (!copies) document.resumes = [];
  const storage = await openCareerStorage();
  try {
    await storage.load(document);
  } finally {
    storage.close();
  }
  const requests = vi
    .spyOn(LivePreview.prototype, "requestReviewPdf")
    .mockRejectedValue(new Error("no compiler"));
  const downloads = vi.mocked(files.downloadFile).mockImplementation(() => {});
  downloads.mockClear();
  const controller = new CareerController();
  controllers.push(controller);
  await controller.initialize();
  window.history.replaceState({}, "", `?scope=${scope}`);
  await render(<CareerWorkspace controller={controller} />);
  return { controller, requests, downloads };
}

const dialog = () =>
  page.getByRole("dialog", { name: "Review with your AI", exact: true });
const heading = (name: string) =>
  dialog().getByRole("heading", { name, level: 2 });
const button = (name: string | RegExp) =>
  dialog().getByRole("button", { name, exact: typeof name === "string" });
const step = (name: string) =>
  dialog()
    .getByRole("navigation", { name: "Review steps" })
    .getByRole("button", { name });
const paste = () =>
  dialog().getByRole("textbox", { name: /^Paste (the|another) proposal$/ });
const discard = () =>
  page.getByRole("alertdialog", { name: "Discard this proposal?" });
const select = () =>
  dialog().getByRole("checkbox", { name: "Select suggestion" }).first();

async function openFromRail() {
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await page.getByRole("menuitem", { name: "Review with your AI" }).click();
}

async function openMenu(item: string) {
  await page
    .getByRole("button", { name: "Actions for Software Engineer", exact: true })
    .last()
    .click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

const wordingEdit = {
  area: "Wording",
  operation: "customize",
  target: { fieldId: "deployment_checks" },
  before: "Automated deployment checks with GitHub Actions.",
  beforeSource: "custom",
  after: "Used GitHub Actions to automate deployment checks.",
  reason: "Emphasize automated checks.",
};
const moveEdit = {
  area: "Content & order",
  operation: "move",
  target: { sectionId: "skills", entryId: "postgresql" },
  before: { afterId: "typescript", beforeId: null },
  after: { afterId: null },
  reason: "Relevant.",
};

const proposal = (edits: unknown[], json?: ResumeReviewExport) =>
  JSON.stringify({
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: "software_engineer",
    language: "en-US",
    baseRevision: json?.resume.revision ?? 1,
    reviewId: json?.review.id ?? "test",
    ...(json && { selectionContextId: json.review.selectionContextId }),
    edits,
  });

async function add(text: string) {
  await step("Add the proposal").click();
  await paste().fill(text);
  await button("Review suggestions").click();
}

it("opens a picker from the AI button, lists the current resume first, and filters long lists", async () => {
  const { requests } = await workspace({ copies: 10 });
  await openFromRail();
  await expect.element(heading("Choose a resume")).toHaveFocus();
  const list = dialog().getByRole("list", { name: "Resumes" });
  await expect
    .element(list.getByRole("button").first())
    .toHaveTextContent(/Software Engineer.*Current/);
  expect(requests).not.toHaveBeenCalled();
  await dialog().getByRole("textbox", { name: "Find a resume" }).fill("copy 3");
  await expect.poll(() => list.getByRole("button").elements().length).toBe(1);
  await list.getByRole("button", { name: /Copy 3/ }).click();
  await expect.element(heading("Set up the review")).toHaveFocus();
  await expect.element(dialog().getByText("How it works")).toBeVisible();
  await expect.element(step("Review and stage")).toBeDisabled();
  await button("Continue").click();
  await expect.element(heading("Give it to your AI")).toHaveFocus();
  await button("Back").click();
  await expect.element(heading("Set up the review")).toHaveFocus();
});

it("offers the AI button in the phone sidebar and creates a first resume from the empty picker", async () => {
  await workspace({ copies: 0, scope: "overview", width: 414 });
  await page.getByRole("button", { name: "Expand sidebar" }).first().click();
  await openFromRail();
  await expect
    .element(dialog().getByText(/You need a resume before/))
    .toBeVisible();
  await button("Create resume").click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("dialog", { name: /Create resume/ }))
    .toBeVisible();
});

it("imports from the resume menu without preparing a PDF and asks for the original only when needed", async () => {
  const { requests } = await workspace();
  await openMenu("Import review proposals");
  await expect.element(heading("Add the proposal")).toBeVisible();
  await paste().fill("Here is the proposal: {}");
  await button("Review suggestions").click();
  await expect
    .element(dialog().getByRole("alert"))
    .toHaveTextContent(/not valid JSON/);
  await expect.element(paste()).toHaveValue("Here is the proposal: {}");
  await add(`\`\`\`json\n${proposal([moveEdit, wordingEdit])}\n\`\`\``);
  await expect
    .element(dialog().getByLabelText("Original review JSON"))
    .toBeVisible();
  await expect.element(paste()).toHaveValue("");
  await add(proposal([wordingEdit]));
  await expect.element(heading("Review and stage")).toHaveFocus();
  await expect.element(select()).toBeEnabled();
  expect(requests).not.toHaveBeenCalled();
});

it("recognizes the JSON it handed over after closing, and stages without choosing it again", async () => {
  const { controller, downloads } = await workspace();
  await openMenu("Review with your AI");
  await button("Continue").click();
  await button("Download JSON only").click();
  const json = JSON.parse(
    downloads.mock.calls[0][0] as string,
  ) as ResumeReviewExport;
  await button("Close").click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Return to AI review" }))
    .not.toBeInTheDocument();

  await openMenu("Import review proposals");
  await add(proposal([moveEdit], json));
  await expect.element(heading("Review and stage")).toBeVisible();
  await select().click();
  await button("Stage selected in Content & order").click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect
    .poll(() => controller.getSnapshot().draft?.scope)
    .toBe("resume-content/software_engineer");
  await page.getByRole("button", { name: "Return to AI review" }).click();
  await expect
    .element(dialog().getByText("Edited in your draft"))
    .toBeVisible();
  // Everything is staged, so closing has nothing to discard.
  await button("Close").click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(controller.isDirty()).toBe(true);
});

it("asks before closing discards suggestions or pasted text, and warns before unloading", async () => {
  await workspace();
  const blocked = () =>
    !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  await openMenu("Import review proposals");
  expect(blocked()).toBe(false);
  await paste().fill("{");
  await button("Close").click();
  await expect
    .element(discard())
    .toHaveTextContent(/text you pasted has not been added/);
  await discard().getByRole("button", { name: "Keep reviewing" }).click();
  await expect.element(paste()).toHaveValue("{");

  await add(proposal([wordingEdit]));
  await select().click();
  expect(blocked()).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect
    .element(discard())
    .toHaveTextContent(/1 suggestion has not been staged/);
  await expect
    .element(discard().getByRole("button", { name: "Keep reviewing" }))
    .toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(discard()).not.toBeInTheDocument();
  await expect.element(select()).toBeChecked();

  document
    .querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  await userEvent.click(document.body, { position: { x: 4, y: 4 } });
  await expect.element(discard()).toBeVisible();
  await discard().getByRole("button", { name: "Discard and close" }).click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.poll(blocked).toBe(false);
  await openMenu("Import review proposals");
  await expect.element(step("Review and stage")).toBeDisabled();
});

it("asks before another resume replaces the proposal and returns when the same one is chosen", async () => {
  await workspace({ copies: 2 });
  await openMenu("Import review proposals");
  await add(proposal([wordingEdit]));
  await select().click();
  await button("Change resume").click();
  await button(/^Software Engineer/).click();
  await expect.element(select()).toBeChecked();
  await button("Change resume").click();
  await button(/^Copy 1/).click();
  await discard().getByRole("button", { name: "Keep reviewing" }).click();
  await button(/^Copy 1/).click();
  await discard().getByRole("button", { name: "Discard and continue" }).click();
  await expect.element(heading("Set up the review")).toBeVisible();
  await expect.element(dialog().getByText(/^Copy 1 ·/)).toBeVisible();
  await expect.element(step("Review and stage")).toBeDisabled();
});

it("keeps import usable after a shared record is deleted", async () => {
  const { controller } = await workspace();
  await openMenu("Review with your AI");
  await button("Continue").click();
  await expect.element(button("Download JSON only")).toBeVisible();
  const head = controller.getSnapshot().head!;
  const { reviewRecordDeletion } = await import("@/lib/career/record-deletion");
  const { request, impact } = (await reviewRecordDeletion(
    head,
    { kind: "entry", id: "typescript" },
    crypto.randomUUID(),
  ))!;
  expect(
    await controller.deleteCareerRecord({
      request,
      sectionId: impact.sectionId,
    }),
  ).toBe("committed");
  await expect
    .element(dialog().getByText("This review is no longer available"))
    .toBeVisible();
  await add(proposal([wordingEdit]));
  await expect.element(select()).toBeEnabled();
  await step("Give it to your AI").click();
  await button("Start again").click();
  await expect.element(button("Download JSON only")).toBeVisible();
  await expect.element(step("Review and stage")).toBeEnabled();
});

it("asks for the original of a focused Wording proposal, then stages it", async () => {
  const { controller, downloads } = await workspace();
  await openMenu("Review with your AI");
  await dialog()
    .getByRole("checkbox", { name: "Content & order", exact: true })
    .click();
  await button("Continue").click();
  await button("Download JSON only").click();
  const file = downloads.mock.calls[0][0] as string;
  const json = JSON.parse(file) as ResumeReviewExport;
  expect(json.review.areas).toEqual(["Wording"]);
  const text = JSON.stringify({
    ...JSON.parse(proposal([wordingEdit, moveEdit], json)),
    schemaVersion: 2,
  });

  // Another tab does not remember what this one handed over.
  const other = text.replaceAll(json.review.selectionContextId, "other");
  await add(other);
  const originalFile = dialog().getByLabelText("Original review JSON");
  await expect.element(originalFile).toBeVisible();
  await userEvent.upload(
    originalFile,
    new File(
      [file.replaceAll(json.review.selectionContextId, "other")],
      "o.json",
    ),
  );
  await expect.element(heading("Review and stage")).toHaveFocus();
  await select().click();
  await button("Stage selected in Wording").click();
  await expect
    .poll(() => controller.getSnapshot().draft?.values)
    .toMatchObject({ deployment_checks: wordingEdit.after });

  // The review continues with the same choices until it is closed.
  await page.getByRole("button", { name: "Return to AI review" }).click();
  await dialog().getByRole("tab", { name: "Content & order" }).click();
  await expect.element(dialog().getByText("Outside this review")).toBeVisible();
  await step("Set up the review").click();
  const content = dialog().getByRole("checkbox", {
    name: "Content & order",
    exact: true,
  });
  await expect.element(content).not.toBeChecked();
  await button("Close").click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await openMenu("Review with your AI");
  await expect.element(content).toBeChecked();
});

it("checks the page count of selected Layout suggestions and clears it when the selection changes", async () => {
  const { controller, requests, downloads } = await workspace();
  requests.mockResolvedValue({
    url: "blob:ready",
    key: "ready",
    tag: { resumeId: "software_engineer", generation: 1, fingerprint: "f" },
    bytes: new Uint8Array([37, 80, 68, 70]),
    revision: 1,
    kind: "saved",
    fileName: "resume.pdf",
    resumeName: "Software Engineer",
    targetPages: 2,
    trigger: "editor-open",
    language: "en-US",
    template: "yabuki-reference@2.0.0",
  });
  const trials = vi
    .spyOn(LivePreview.prototype, "requestTrial")
    .mockResolvedValue(new Uint8Array([37]));
  const map = vi.mocked(readPageMap).mockRejectedValue(new Error("unreadable"));
  await openMenu("Review with your AI");
  await button("Continue").click();
  await button("Download JSON").click();
  const json = JSON.parse(
    downloads.mock.calls[0][0] as string,
  ) as ResumeReviewExport;
  const margin = (settingKey: string) => ({
    area: "Layout",
    operation: "setLayout",
    target: { settingKey, unit: "mm" },
    before: 35,
    after: 20,
    reason: "Use the page better.",
  });
  await add(proposal([margin("marginLeft"), margin("marginRight")], json));
  await expect.element(button("Check page count")).toBeDisabled();
  await select().click();
  trials.mockClear();
  map
    .mockResolvedValueOnce({ spaceLeftMm: [2, 2, 2, 90], sections: [] })
    .mockResolvedValueOnce({
      spaceLeftMm: [2, 2, 8],
      sections: [
        {
          sectionId: "experience",
          startPage: 1,
          startMm: 20,
          endPage: 2,
          endMm: 40,
        },
      ],
    });
  await button("Check page count").click();
  const result = dialog().getByText("3 pages, was 4");
  await expect.element(result).toBeVisible();
  await expect
    .element(dialog().getByText(/Continues on another page: EXPERIENCE/))
    .toBeVisible();
  expect(
    trials.mock.calls.map(([, , { layout }]) => layout.marginLeft),
  ).toEqual([35, 20]);
  await dialog()
    .getByRole("checkbox", { name: "Select suggestion" })
    .nth(1)
    .click();
  await expect.element(result).not.toBeInTheDocument();
  await button("Check page count").click();
  await expect
    .element(dialog().getByText(/could not be checked/))
    .toBeVisible();
  const { head, draft } = controller.getSnapshot();
  expect(head!.revision).toBe(json.resume.revision);
  expect(draft).toBeNull();
});
