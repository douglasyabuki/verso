import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { LiveOutput } from "@/components/career/live-output";
import { createCareerDocument } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import { LivePreview, type ResumePreview } from "@/stores/output/live-preview";

vi.mock("@/components/output/lazy-pdf-preview", () => ({
  default: () => null,
}));

type Snapshot = ReturnType<LivePreview["getSnapshot"]>;

const output = {
  tag: { generation: 1, resumeId: "resume", fingerprint: "pdf" },
  key: "pdf",
  url: "blob:displayed",
  bytes: new Uint8Array(),
  targetPages: 2,
  template: "yabuki-reference@2.0.0",
  language: "en-US",
  resumeName: "Resume",
};
const draftPdf: ResumePreview = { ...output, kind: "draft" };
const savedPdf: ResumePreview = {
  ...output,
  kind: "saved",
  fileName: "Saved-Resume.pdf",
  revision: 4,
  trigger: "editor-open",
};

afterEach(() => vi.restoreAllMocks());

/** Render the pane over a fixed coordinator snapshot and open its options menu. */
async function openMenu(
  patch: Partial<Snapshot>,
  { live = true, editor = true } = {},
) {
  const coordinator = new LivePreview();
  let snapshot: Snapshot = { ...coordinator.getSnapshot(), ...patch };
  vi.spyOn(coordinator, "getSnapshot").mockImplementation(() => snapshot);
  const requestSaved = vi.spyOn(coordinator, "requestSaved");
  const downloads: { href: string; name: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ href: this.href, name: this.download });
  });
  const document = createCareerDocument();
  const resume = createResume(document, "en-US");
  document.resumes = [resume];
  const screen = await render(
    <LiveOutput
      preview={{
        coordinator,
        selected: resume.id,
        selectResume: () => {},
        commands: { update: () => {}, mobile: () => {} },
      }}
      head={{ workspaceId: "guest", generation: 1, revision: 4, document }}
      resume={resume}
      visible
      showSelector={false}
      onIssue={() => {}}
      reading={{
        identity: "resume",
        ref: { current: { page: 1, scale: "page-width" } },
      }}
      livePreview={{
        enabled: live,
        editor,
        change: () => {},
        status: "",
        retry: () => {},
      }}
    />,
  );
  await screen.getByRole("button", { name: "PDF preview options" }).click();
  return {
    screen,
    downloads,
    requestSaved,
    item: page.getByRole("menuitem", { name: /^Download draft PDF/ }),
    /** Change the coordinator without rendering, as an edit before the click does. */
    change: (next: Partial<Snapshot>) => {
      snapshot = { ...snapshot, ...next };
    },
  };
}

it.each([
  ["Draft PDF · Unsaved", draftPdf, false],
  ["Draft matches saved PDF", savedPdf, true],
] as const)(
  "downloads the verified PDF as an unsaved draft while the status reads %s",
  async (status, displayed, matchesSaved) => {
    const { screen, item, downloads, requestSaved } = await openMenu({
      draft: true,
      displayed,
      verifiedDraft: displayed,
      matchesSaved,
    });
    await expect.element(screen.getByText(status)).toBeVisible();
    await expect.element(item).toHaveTextContent(/^Download draft PDF$/);
    await item.click();
    expect(downloads).toEqual([
      { href: "blob:displayed", name: "verso-unsaved-draft.pdf" },
    ]);
    expect(requestSaved).not.toHaveBeenCalled();
  },
);

it.each<[string, Partial<Snapshot>, { live?: boolean; editor?: boolean }]>([
  ["PDF is updating", { draft: true, phase: "updating" }, {}],
  ["PDF is updating", { draft: true, phase: "pending" }, {}],
  // A displayed PDF alone never enables the action.
  ["PDF is updating", { draft: true, phase: "idle" }, {}],
  ["Choose Update preview", { draft: true, phase: "pending" }, { live: false }],
  ["Out of date. Choose Retry", { draft: true, phase: "failed" }, {}],
  ["Resolve Issues first", { draft: true, phase: "blocked" }, {}],
  ["Resolve the save conflict first", { draft: true, phase: "paused" }, {}],
  ["No unsaved changes", { draft: false }, {}],
  ["Open Wording, Layout, or Content & order", {}, { editor: false }],
])(
  "explains %s while no draft is verified (%o, %o)",
  async (hint, patch, mode) => {
    const { item } = await openMenu({ displayed: draftPdf, ...patch }, mode);
    await expect.element(item).toHaveAttribute("aria-disabled", "true");
    await expect.element(item).toHaveTextContent(hint);
    await expect
      .element(page.getByRole("menuitem", { name: "Download saved PDF" }))
      .not.toHaveAttribute("aria-disabled", "true");
  },
);

it("downloads nothing when an edit lands between the render and the click", async () => {
  const { item, downloads, change } = await openMenu({
    draft: true,
    displayed: draftPdf,
    verifiedDraft: draftPdf,
  });
  change({ verifiedDraft: null, phase: "pending" });
  await item.click();
  expect(downloads).toEqual([]);
});
