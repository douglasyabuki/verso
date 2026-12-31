import "pdfjs-dist/web/pdf_viewer.css";

import { useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { CommittedOutput } from "@/components/career/committed-output";
import { ResumeComparison } from "@/components/career/resume-comparison";
import PdfPreview, { type StagedPdf } from "@/components/output/pdf-preview";
import type { PdfViewPosition } from "@/hooks/output/use-pdf-document";
import { createCareerDocument } from "@/lib/career/model";
import type {
  PreviewRequest,
  PreviewWorkerInput,
  PreviewWorkerOutput,
} from "@/lib/career/preview-protocol";
import { CareerController } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import { LivePreview } from "@/stores/output/live-preview";
import { previewPdf } from "@/tests/fixtures/pdf";

const runtime = vi.hoisted(() => ({
  created: 0,
  closed: 0,
  compile: vi.fn(),
}));
vi.mock("@/stores/output/renderer-compiler", () => ({
  RendererCompiler: class {
    constructor() {
      runtime.created += 1;
    }
    compile = runtime.compile;
    close = () => {
      runtime.closed += 1;
    };
  },
}));
// Use the real PDF.js viewer without Next's dynamic-loader boundary.
vi.mock("@/components/output/lazy-pdf-preview", async () => ({
  default: (await import("@/components/output/pdf-preview")).default,
}));

const OriginalWorker = globalThis.Worker;
const workers = new Set<Worker>();
const urls = { created: [] as string[], revoked: [] as string[] };

beforeEach(() => {
  workers.clear();
  urls.created = [];
  urls.revoked = [];
  runtime.created = 0;
  runtime.closed = 0;
  runtime.compile.mockReset();
  runtime.compile.mockImplementation(async () => ({ bytes: previewPdf() }));
  globalThis.Worker = class extends OriginalWorker {
    constructor(...args: ConstructorParameters<typeof Worker>) {
      super(...args);
      workers.add(this);
    }
    terminate() {
      workers.delete(this);
      super.terminate();
    }
  };
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  vi.spyOn(URL, "createObjectURL").mockImplementation((value) => {
    const url = create(value);
    urls.created.push(url);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
    urls.revoked.push(url);
    revoke(url);
  });
});

afterEach(async () => {
  await cleanup();
  await expect.poll(liveWorkers).toBe(0);
  globalThis.Worker = OriginalWorker;
  vi.restoreAllMocks();
});

/** Committed fixture with one ready English resume. */
function head(
  revision = 1,
  name = "Application",
  fullName = "Ana",
): CareerHead {
  const document = createCareerDocument();
  document.profile.fields[0].wording = { "en-US": fullName };
  document.resumes = [
    {
      id: "resume",
      name,
      language: "en-US",
      template: "yabuki-reference@2.0.0",
      selection: [],
      overrides: {},
      layout: { ...document.defaults },
    },
  ];
  return {
    key: "guest",
    workspaceId: "workspace",
    revision,
    generation: 1,
    document,
  };
}

const liveWorkers = () => workers.size;
const liveUrls = () =>
  urls.created.filter((url) => !urls.revoked.includes(url)).length;

it("keeps each comparison position through a failed refresh and clamps only the shorter replacement", async () => {
  await page.viewport(1440, 950);
  const jobs: PreviewRequest[] = [];
  const preparation = {
    onmessage: null as ((event: { data: PreviewWorkerOutput }) => void) | null,
    postMessage(message: PreviewWorkerInput) {
      if (message.kind === "run") jobs.push(message.request);
      else if (message.kind === "begin" || message.kind === "pieces")
        queueMicrotask(() => preparation.send({ kind: "ack", id: message.id }));
    },
    send(data: PreviewWorkerOutput) {
      this.onmessage?.({ data });
    },
    terminate() {},
  };
  const TrackedWorker = globalThis.Worker;
  globalThis.Worker = class extends TrackedWorker {
    constructor(...args: ConstructorParameters<typeof Worker>) {
      if (String(args[0]).includes("preview.worker"))
        return preparation as unknown as Worker;
      super(...args);
    }
  };
  const current = head(1, "Left application");
  const right = {
    ...current.document.resumes[0],
    id: "right",
    name: "Right application",
  };
  current.document.resumes.push(right);
  const coordinator = new LivePreview();
  const state = new CareerController().getSnapshot();
  const view = (value: CareerHead) => (
    <div style={{ width: 1000 }}>
      <ResumeComparison
        head={value}
        coordinator={coordinator}
        onIssue={() => {}}
      />
    </div>
  );
  const complete = (job: PreviewRequest, artifact: string, count: 1 | 3) =>
    preparation.send({
      kind: "ready",
      result: {
        id: job.id,
        fingerprint: artifact,
        bytes: previewPdf(artifact, count),
        targetPages: 2,
        template: right.template,
      },
    });
  coordinator.observe({ ...state, head: current }, false);
  const screen = await render(view(current));
  try {
    await screen.getByRole("tab", { name: "PDFs", exact: true }).click();
    await expect.poll(() => jobs.length).toBe(1);
    complete(jobs[0], "left-original", 3);
    const left = screen.getByRole("region", {
      name: "Left · Left application",
      exact: true,
    });
    const rightSide = screen.getByRole("region", {
      name: "Right · Right application",
      exact: true,
    });
    await expect
      .element(left.getByText("First page search needle", { exact: true }))
      .toBeVisible();
    await expect
      .element(rightSide.getByRole("status"))
      .toHaveTextContent("Preparing saved PDF");
    await expect.poll(() => jobs.length).toBe(2);
    complete(jobs[1], "right-original", 3);
    const leftPage = left.getByRole("textbox", {
      name: "Left PDF page number",
    });
    const rightPage = rightSide.getByRole("textbox", {
      name: "Right PDF page number",
    });
    await expect.element(rightPage).toHaveValue("1");
    await rightSide.getByRole("button", { name: "Next page" }).click();
    await expect.element(rightPage).toHaveValue("2");
    await leftPage.fill("3");
    await userEvent.keyboard("{Enter}");
    await expect.element(leftPage).toHaveValue("3");
    await expect.element(rightPage).toHaveValue("2");

    const next = { ...current, revision: 2 };
    coordinator.observe({ ...state, head: next }, false);
    await screen.rerender(view(next));
    await expect
      .element(left.getByRole("status"))
      .toHaveTextContent("Previous saved PDF · Revision 1");
    await expect.poll(() => jobs.length).toBe(3);
    preparation.send({
      kind: "failed",
      id: jobs[2].id,
      message: "Compiler failure",
      log: "",
    });
    await expect.poll(() => jobs.length).toBe(4);
    preparation.send({
      kind: "ready",
      result: {
        id: jobs[3].id,
        fingerprint: "right-original",
        targetPages: 2,
        template: right.template,
        reuse: "saved",
      },
    });
    await expect.element(left.getByRole("alert")).toBeVisible();
    await expect.element(leftPage).toHaveValue("3");
    await expect.element(rightPage).toHaveValue("2");
    await left.getByRole("button", { name: /Retry PDF/ }).click();
    await expect.poll(() => jobs.length).toBe(5);
    complete(jobs[4], "left-updated", 1);
    await expect.element(leftPage).toHaveValue("1");
    await expect.element(leftPage).toBeDisabled();
    await expect.element(rightPage).toHaveValue("2");
    const leftScroller = left
      .getByRole("region", { name: /Left PDF pages/ })
      .element();
    expect(leftScroller.scrollTop).toBeLessThan(24);
    await expect
      .element(left.getByRole("status"))
      .not.toHaveTextContent("Previous saved PDF");
    await expect.poll(liveUrls).toBe(2);
    await screen.unmount();
    await expect.poll(liveWorkers).toBe(0);
    await expect.poll(liveUrls).toBe(0);
  } finally {
    await cleanup();
    coordinator.dispose();
    globalThis.Worker = TrackedWorker;
  }
});

function frame(children: React.ReactNode) {
  return <div style={{ height: 700, display: "flex" }}>{children}</div>;
}

it("returns compiler, PDF.js worker, blob URL, and listener counts to declared bounds across refresh, hide, failure, replacement, and unmount", async () => {
  await page.viewport(1440, 900);
  const added = vi.spyOn(document, "addEventListener");
  const removed = vi.spyOn(document, "removeEventListener");
  // Live listeners: not explicitly removed and not released by an aborted signal.
  const visibility = () =>
    added.mock.calls.filter(
      ([type, listener, options]) =>
        type === "visibilitychange" &&
        !(options as AddEventListenerOptions | undefined)?.signal?.aborted &&
        !removed.mock.calls.some(
          ([other, removedListener]) =>
            other === "visibilitychange" && removedListener === listener,
        ),
    ).length;
  const onIssue = () => {};
  const view = (value: CareerHead, visible = true) =>
    frame(<CommittedOutput head={value} onIssue={onIssue} visible={visible} />);
  const screen = await render(view(head()));
  const refresh = () =>
    screen.getByRole("button", { name: "Refresh preview" }).click();
  const pages = () =>
    page
      .getByRole("region", { name: "PDF document pages" })
      .getByText("First page search needle");

  await refresh();
  await expect.element(pages()).toBeVisible();
  await expect.poll(liveWorkers).toBe(1);
  expect(liveUrls()).toBe(1);

  // Rapid committed changes and refreshes keep one compiler, one retained URL,
  // and one viewer worker after settling.
  for (let revision = 2; revision <= 4; revision += 1) {
    await screen.rerender(view(head(revision, `Application ${revision}`)));
    await refresh();
  }
  await expect
    .element(screen.getByText(/Last successful preview/))
    .toHaveTextContent(/Application 4.*Current/);
  await expect.element(pages()).toBeVisible();
  await expect.poll(liveWorkers).toBe(1);
  expect(liveUrls()).toBe(1);
  expect(runtime.created).toBe(1);

  // Hiding releases the viewer and its worker but keeps the retained PDF.
  const latest = head(4, "Application 4");
  await screen.rerender(view(latest, false));
  await expect.poll(liveWorkers).toBe(0);
  expect(liveUrls()).toBe(1);
  await screen.rerender(view(latest));
  await expect.element(pages()).toBeVisible();
  await expect.poll(liveWorkers).toBe(1);
  expect(runtime.compile).toHaveBeenCalledTimes(4);

  // Failure retains the last PDF and its URL.
  runtime.compile.mockRejectedValueOnce(new Error("Compilation failed"));
  const changed = head(5, "Application 5");
  await screen.rerender(view(changed));
  await refresh();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent(/Compilation failed/);
  expect(liveUrls()).toBe(1);
  await expect.element(pages()).toBeVisible();

  // Replacement (new generation) closes the compiler before further work.
  await screen.rerender(view({ ...changed, generation: 2 }));
  expect(runtime.closed).toBe(runtime.created);
  await refresh();
  await expect
    .element(screen.getByText(/Last successful preview/))
    .toHaveTextContent(/generation 2 · Current/);
  await expect.poll(liveWorkers).toBe(1);
  expect(liveUrls()).toBe(1);
  expect(runtime.created - runtime.closed).toBe(1);
  // Other owners (PDF.js) may listen too; only the settled return to baseline is a bound.

  await screen.unmount();
  await expect.poll(liveWorkers).toBe(0);
  expect(liveUrls()).toBe(0);
  expect(runtime.closed).toBe(runtime.created);
  expect(visibility()).toBe(0);
});

it("retains the rendered page when a staged PDF fails, then clamps a valid shorter PDF", async () => {
  await page.viewport(1440, 900);
  const blob = (bytes: Uint8Array<ArrayBuffer>) =>
    URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const original = blob(previewPdf());
  const corrupt = blob(new TextEncoder().encode("not a PDF"));
  const shorter = blob(previewPdf("Shorter", 1));
  const failure = vi.fn();
  function Staging({ next }: { next?: string }) {
    const [visible, setVisible] = useState(original);
    const [failed, setFailed] = useState("");
    const position = useRef<PdfViewPosition>({ page: 1, scale: "page-width" });
    const candidate = (url: string): StagedPdf => ({
      source: { url, key: url, fileName: "fixture.pdf" },
      targetPages: 3,
      onRendered: (value) => {
        position.current = value;
        setVisible(url);
      },
      onFailure: (reason) => {
        failure(reason);
        setFailed(url);
      },
    });
    return frame(
      <PdfPreview
        staging={{
          displayed: candidate(visible),
          candidate:
            next && next !== visible && next !== failed
              ? candidate(next)
              : null,
          position,
        }}
      />,
    );
  }
  const screen = await render(<Staging />);
  try {
    const number = screen.getByRole("textbox", { name: "PDF page number" });
    const zoom = screen.getByRole("textbox", { name: "PDF zoom" });
    await expect.element(zoom).toBeEnabled();
    await zoom.fill("125");
    await userEvent.keyboard("{Enter}");
    const scroller =
      document.querySelector<HTMLElement>(".pdfViewer")!.parentElement!;
    const start = scroller.scrollTop;
    const scrollTo = vi.spyOn(scroller, "scrollTo");
    await number.fill("3");
    await userEvent.keyboard("{Enter}");
    await expect.element(number).toHaveValue("3");
    // Check the requested motion and arrival: a busy machine can drop the frames between.
    const smooth = scrollTo.mock.calls
      .map(([options]) => options as unknown as ScrollToOptions)
      .find(({ behavior }) => behavior === "smooth");
    expect(smooth?.top).toBeGreaterThan(start);
    await expect
      .poll(() => Math.abs(scroller.scrollTop - smooth!.top!))
      .toBeLessThan(2);
    await expect.element(number).toHaveValue("3");
    await screen.rerender(<Staging next={corrupt} />);
    await expect.poll(() => failure.mock.calls.length).toBe(1);
    await expect.element(number).toHaveValue("3");
    await expect.element(zoom).toHaveValue("125%");
    await expect.poll(liveWorkers).toBe(1);
    await screen.rerender(<Staging next={shorter} />);
    await expect.element(number).toHaveValue("1");
    await expect.element(zoom).toHaveValue("125%");
    await expect.poll(liveWorkers).toBe(1);
  } finally {
    await screen.unmount();
    for (const url of [original, corrupt, shorter]) URL.revokeObjectURL(url);
  }
});

it("closes a viewer whose first page is still loading without an unhandled rejection", async () => {
  const rejections: unknown[] = [];
  const reject = (event: PromiseRejectionEvent) =>
    rejections.push(event.reason);
  window.addEventListener("unhandledrejection", reject);
  const pageRequested = Promise.withResolvers<void>();
  const TrackedWorker = globalThis.Worker;
  globalThis.Worker = class extends TrackedWorker {
    postMessage(message: unknown, options?: unknown) {
      super.postMessage(message, options as StructuredSerializeOptions);
      if ((message as { action?: string }).action === "GetPage")
        pageRequested.resolve();
    }
  };
  const url = URL.createObjectURL(
    new Blob([previewPdf()], { type: "application/pdf" }),
  );
  try {
    const screen = await render(
      <PdfPreview
        document={{ key: "loading", url, fileName: "Loading.pdf" }}
      />,
    );
    await pageRequested.promise;
    await screen.unmount();
    // PDF.js answers the page request before it releases the worker.
    await expect.poll(liveWorkers).toBe(0);
    await new Promise((resolve) => setTimeout(resolve));
    expect(rejections).toEqual([]);
  } finally {
    window.removeEventListener("unhandledrejection", reject);
    URL.revokeObjectURL(url);
  }
});

it.each([
  ["after its first render", false],
  ["during its first render", true],
])(
  "skips fitting a viewer hidden %s and fits it when shown",
  async (_case, early) => {
    await page.viewport(1440, 900);
    const errors = vi.spyOn(console, "error");
    const url = URL.createObjectURL(
      new Blob([previewPdf()], { type: "application/pdf" }),
    );
    // PDF.js marks a page as loaded when its rendering starts, not when it ends.
    const started = Promise.withResolvers<void>();
    const observer = new MutationObserver(() => {
      const first = document.querySelector(".pdfViewer .page[data-loaded]");
      if (!first) return;
      observer.disconnect();
      if (early)
        first.closest<HTMLElement>("[data-host]")!.style.display = "none";
      started.resolve();
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ["data-loaded"],
    });
    const screen = await render(
      <div data-host style={{ height: 700, display: "flex" }}>
        <PdfPreview document={{ key: "hidden", url, fileName: "Hidden.pdf" }} />
      </div>,
    );
    try {
      await started.promise;
      const host = screen.container.querySelector<HTMLElement>("[data-host]")!;
      const opening = screen.getByText("Opening your PDF");
      const zoom = screen.getByRole("textbox", {
        name: "PDF zoom",
        includeHidden: true,
      });
      const width = () => (zoom.element() as HTMLInputElement).value;
      const frames = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      if (!early) {
        await expect.element(opening).not.toBeInTheDocument();
        await frames();
        host.style.display = "none";
      }
      // The text layer follows the canvas, so rendering has finished while hidden.
      await expect
        .poll(() => document.querySelector(".pdfViewer .textLayer"))
        .not.toBeNull();
      await frames();
      const before = width();
      host.style.display = "flex";
      await expect.element(opening).not.toBeInTheDocument();
      expect(width()).toBe(before);
      host.style.display = "none";
      await frames();
      host.style.width = "600px";
      host.style.display = "flex";
      await expect.poll(width).not.toBe(before);
      expect(
        errors.mock.calls.filter(([message]) =>
          String(message).includes("offsetParent"),
        ),
      ).toEqual([]);
    } finally {
      observer.disconnect();
      await screen.unmount();
      URL.revokeObjectURL(url);
    }
  },
);
