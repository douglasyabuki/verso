import { afterEach, expect, it, vi } from "vitest";

import { createCareerDocument } from "@/lib/career/model";
import type {
  PreviewRequest,
  PreviewWorkerInput,
  PreviewWorkerOutput,
} from "@/lib/career/preview-protocol";
import { createResume } from "@/lib/career/resumes";
import { CareerController } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import { LivePreview, ReviewPdfBlocked } from "@/stores/output/live-preview";

class PreviewWorker {
  static instance: PreviewWorker;

  onmessage: ((event: { data: PreviewWorkerOutput }) => void) | null = null;
  jobs: PreviewRequest[] = [];
  stopped: number[] = [];

  constructor() {
    PreviewWorker.instance = this;
  }

  postMessage(message: PreviewWorkerInput) {
    if (message.kind === "run") this.jobs.push(message.request);
    else if (message.kind === "supersede") this.stopped.push(message.id);
    else queueMicrotask(() => this.reply({ kind: "ack", id: message.id }));
  }

  reply(message: PreviewWorkerOutput) {
    this.onmessage?.({ data: message });
  }

  terminate() {}
}

function setup() {
  PreviewWorker.instance = undefined!;
  vi.stubGlobal("Worker", PreviewWorker);
  vi.useFakeTimers();
  const document = createCareerDocument();
  const name = document.profile.fields[0];
  name.wording["en-US"] = "Saved";
  document.summary.wording["en-US"] = "Platform engineer.";
  const resume = createResume(document, "en-US");
  resume.summaryIncluded = true;
  document.resumes = [resume];
  const head: CareerHead = {
    workspaceId: "owner",
    generation: 1,
    revision: 1,
    document,
  };
  const controller = new CareerController();
  const state = { ...controller.getSnapshot(), head };
  vi.spyOn(controller, "getSnapshot").mockReturnValue(state);
  const preview = new LivePreview();
  // An editor with Live preview on, as the workspace configures it by default.
  preview.configure(resume.id, true, true, controller, true);
  return { preview, state, name, resume, controller };
}

function finish(
  worker: PreviewWorker,
  request: PreviewRequest,
  fingerprint: string,
) {
  worker.reply({
    kind: "ready",
    result: {
      id: request.id,
      fingerprint,
      targetPages: 2,
      template: "yabuki-reference@2.0.0",
      bytes: new Uint8Array([37, 80, 68, 70]),
    },
  });
}

it("renders another pinned resume across a Save while Manual preview is hidden", async () => {
  const { preview, state, resume, controller } = setup();
  const other = { ...resume, id: "second", name: "Second resume" };
  state.head.document.resumes.push(other);
  const original = state.head;
  const abort = new AbortController();
  try {
    preview.configure(resume.id, false, false, controller, false);
    const result = preview.requestReviewPdf(
      controller,
      original,
      other.id,
      abort.signal,
    );
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    const [job] = worker.jobs;
    expect(job).toMatchObject({ resumeId: other.id, revision: 1, draft: null });
    state.head = { ...original, revision: 2 };
    preview.observe(state, false);
    expect(worker.stopped).toEqual([]);
    finish(worker, job, "pinned");
    await expect(result).resolves.toMatchObject({
      revision: 1,
      kind: "saved",
      tag: {
        generation: original.generation,
        resumeId: other.id,
        fingerprint: "pinned",
      },
    });
    expect(preview.getSnapshot()).toMatchObject({
      saved: null,
      candidate: null,
      displayed: null,
    });
  } finally {
    abort.abort();
    preview.dispose();
  }
});

it("reuses matching saved bytes and rejects canceled or blocked review completions", async () => {
  const { preview, state, resume, controller } = setup();
  const abort = new AbortController();
  const canceled = new AbortController();
  try {
    preview.configure(resume.id, false, false, controller, false);
    const deliver = vi.fn();
    preview.requestSaved("download", deliver);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    finish(worker, worker.jobs[0], "shared-fingerprint");
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce());

    const result = preview.requestReviewPdf(
      controller,
      state.head,
      resume.id,
      abort.signal,
    );
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    const reuse = worker.jobs[1];
    expect(reuse.reuse.saved).toBe("shared-fingerprint");
    worker.reply({
      kind: "ready",
      result: {
        id: reuse.id,
        reuse: "saved",
        fingerprint: "shared-fingerprint",
        template: "yabuki-reference@2.0.0",
        targetPages: 2,
      },
    });
    const pinned = await result;
    const saved = deliver.mock.calls[0][0];
    expect(pinned.bytes).toBe(saved.bytes);
    expect(pinned.url).not.toBe(saved.url);
    expect(preview.currentSaved()).toBe(saved);

    const closing = preview.requestReviewPdf(
      controller,
      state.head,
      resume.id,
      canceled.signal,
    );
    const canceledResult = expect(closing).rejects.toMatchObject({
      name: "AbortError",
    });
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    canceled.abort();
    await canceledResult;
    finish(worker, worker.jobs[2], "late");
    await vi.advanceTimersByTimeAsync(1);
    expect(preview.currentSaved()).toBe(saved);

    const blocked = preview.requestReviewPdf(
      controller,
      state.head,
      resume.id,
      abort.signal,
    );
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(4));
    worker.reply({
      kind: "blocked",
      id: worker.jobs[3].id,
      issues: [
        {
          id: "heading",
          recordId: "experience",
          code: "missing-heading",
          message: "Add a heading.",
        },
      ],
    });
    await expect(blocked).rejects.toBeInstanceOf(ReviewPdfBlocked);
    expect(preview.getIssues()).toEqual([]);
  } finally {
    abort.abort();
    canceled.abort();
    preview.dispose();
  }
});

it("pins a capture to the reviewed content while ordinary saved actions follow new heads", async () => {
  const { preview, state, resume, controller } = setup();
  try {
    preview.configure(resume.id, false, false, controller, false);
    const capture = preview.requestCapture(controller, state.head, resume.id);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const changed = structuredClone(state.head);
    changed.revision++;
    changed.document.profile.fields[0].wording["en-US"] = "Different";
    preview.observe({ ...state, head: changed }, false);
    await expect(capture).rejects.toThrow(/changed/);
    expect(preview.getSnapshot().actions).toEqual([]);
  } finally {
    preview.dispose();
  }
});

it("reports readiness blockers through Issues and lets failed capture renders retry", async () => {
  const { preview, state, resume, controller } = setup();
  try {
    const capture = preview.requestCapture(controller, state.head, resume.id);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    worker.reply({
      kind: "failed",
      id: worker.jobs[0].id,
      message: "Render interrupted",
      log: "",
    });
    await expect(capture).rejects.toThrow("Render interrupted");
    const retry = preview.requestCapture(controller, state.head, resume.id);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    const issue = {
      id: "name",
      recordId: "profile",
      code: "missing-wording",
      message: "Enter a name.",
    } as const;
    worker.reply({ kind: "blocked", id: worker.jobs[1].id, issues: [issue] });
    await expect(retry).rejects.toThrow(/Issues/);
    expect(preview.getIssues()).toEqual([issue]);
  } finally {
    preview.dispose();
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("joins the one saved request, follows a newer head, and cancels delivery on resume switch", async () => {
  const { preview, state, resume } = setup();
  const download = vi.fn();
  const capture = vi.fn();
  try {
    preview.requestSaved("download", download);
    preview.requestSaved("download", download);
    preview.requestSaved("capture", capture);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    const [first] = worker.jobs;
    const head = { ...state.head, revision: 2 };
    preview.observe({ ...state, head }, false);
    expect(worker.stopped).toEqual([first.id]);
    finish(worker, first, "stale");
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(download).not.toHaveBeenCalled();
    finish(worker, worker.jobs[1], "saved-head");
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "saved", revision: 2 }),
    );
    const other = { ...resume, id: "another" };
    const next = {
      ...head,
      revision: 3,
      document: { ...head.document, resumes: [resume, other] },
    };
    preview.observe({ ...state, head: next }, false);
    preview.requestSaved("download", download);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    preview.observe(
      {
        ...state,
        head: {
          ...next,
          revision: 4,
          document: { ...next.document, resumes: [other] },
        },
      },
      false,
    );
    finish(worker, worker.jobs[2], "wrong-resume");
    await vi.advanceTimersByTimeAsync(1);
    expect(download).toHaveBeenCalledTimes(1);
    expect(preview.getSnapshot().actions).toEqual([]);
  } finally {
    preview.dispose();
  }
});

it("preempts an automatic draft for a saved action and rejects staging after a newer edit", async () => {
  const { preview, state, resume, name } = setup();
  const draft = {
    workspaceId: state.head.workspaceId,
    generation: 1,
    baselineRevision: 1,
    draftId: "wording",
    draftVersion: 2,
    scope: `resume-wording/${resume.id}`,
    baseline: resume.overrides,
    values: { [name.id]: "First" },
  };
  const download = vi.fn();
  try {
    preview.setVisible(true);
    preview.interaction(true, false);
    preview.observe({ ...state, draft }, true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(preview.getSnapshot().phase).toBe("pending");
    preview.interaction(false, false);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    const [draftJob] = worker.jobs;
    expect(draftJob.draft?.version).toBe(2);
    preview.requestSaved("download", download);
    expect(worker.stopped).toEqual([draftJob.id]);
    worker.reply({ kind: "obsolete", id: draftJob.id });
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(worker.jobs[1].draft).toBeNull();
    finish(worker, worker.jobs[1], "saved");
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    finish(worker, worker.jobs[2], "draft");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    const discardedCandidate = preview.getSnapshot().candidate!;
    preview.observe({ ...state, draft, saving: true }, true);
    expect(preview.promote(discardedCandidate)).toBe(false);
    preview.observe({ ...state, draft, saving: false }, true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(4));
    expect(worker.jobs[3].draft?.version).toBe(2);
    finish(worker, worker.jobs[3], "draft");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    const candidate = preview.getSnapshot().candidate!;
    preview.observe(
      {
        ...state,
        draft: { ...draft, draftVersion: 3, values: { [name.id]: "Newer" } },
      },
      true,
    );
    expect(preview.promote(candidate)).toBe(false);
    expect(preview.getSnapshot().saved?.tag.fingerprint).toBe("saved");
  } finally {
    preview.dispose();
  }
});

it("prepares both committed resumes on one worker and joins a matching download", async () => {
  const { preview, state, resume } = setup();
  const right = { ...resume, id: "right" };
  const head = {
    ...state.head,
    document: { ...state.head.document, resumes: [resume, right] },
  };
  const pair = [resume.id, right.id];
  const download = vi.fn();
  try {
    preview.observe({ ...state, head }, false);
    preview.compare(pair, pair);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    const [leftJob] = worker.jobs;
    expect(leftJob).toMatchObject({
      resumeId: resume.id,
      draft: null,
      inspect: false,
    });
    preview.requestSaved("download", download);
    finish(worker, leftJob, "left-pdf");
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(download).toHaveBeenCalledExactlyOnceWith(
      preview.getComparison().get(resume.id)?.output,
    );
    expect(preview.getComparison().get(resume.id)?.phase).toBe("ready");
    expect(worker.jobs[1]).toMatchObject({
      resumeId: right.id,
      draft: null,
      inspect: false,
    });
    finish(worker, worker.jobs[1], "right-pdf");
    await vi.waitFor(() =>
      expect(preview.getComparison().get(right.id)?.phase).toBe("ready"),
    );

    preview.compare(pair, []);
    preview.compare(pair.toReversed(), pair.toReversed());
    await vi.advanceTimersByTimeAsync(301);
    expect(worker.jobs).toHaveLength(2);
    expect(preview.getComparison().get(right.id)?.output?.tag.fingerprint).toBe(
      "right-pdf",
    );
  } finally {
    preview.dispose();
  }
});

it("keeps swap work, rejects a superseded side, and revalidates retained bytes after a Save", async () => {
  const { preview, state, resume } = setup();
  const right = { ...resume, id: "right" };
  const third = { ...resume, id: "third" };
  const head = {
    ...state.head,
    document: { ...state.head.document, resumes: [resume, right, third] },
  };
  try {
    preview.observe({ ...state, head }, false);
    preview.compare([right.id, resume.id], [right.id, resume.id]);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    const [obsolete] = worker.jobs;
    preview.compare([resume.id, right.id], [resume.id, right.id]);
    expect(worker.stopped).toEqual([]);
    preview.compare([resume.id, third.id], [resume.id, third.id]);
    expect(worker.stopped).toEqual([obsolete.id]);
    expect(worker.jobs).toHaveLength(1);
    finish(worker, obsolete, "obsolete");
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(preview.getComparison().has(right.id)).toBe(false);
    finish(worker, worker.jobs[1], "left-pdf");
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    const left = preview.getComparison().get(resume.id)?.output;
    worker.reply({
      kind: "failed",
      id: worker.jobs[2].id,
      message: "Failed",
      log: "",
    });
    await vi.waitFor(() =>
      expect(preview.getComparison().get(third.id)?.phase).toBe("failed"),
    );
    expect(preview.getComparison().get(resume.id)?.output).toBe(left);
    preview.retryComparison(third.id);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(4));
    preview.compare([resume.id, third.id], []);
    finish(worker, worker.jobs[3], "hidden-tab");
    await vi.waitFor(() =>
      expect(preview.getComparison().get(third.id)?.phase).toBe("pending"),
    );
    expect(preview.getComparison().get(third.id)?.output).toBeNull();

    const next = { ...head, revision: head.revision + 1 };
    preview.observe({ ...state, head: next }, false);
    preview.compare([resume.id, third.id], [resume.id, third.id]);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(5));
    const reuse = worker.jobs[4];
    expect(reuse.reuse.saved).toBe("left-pdf");
    worker.reply({
      kind: "ready",
      result: {
        id: reuse.id,
        fingerprint: "left-pdf",
        targetPages: 1,
        template: resume.template,
        reuse: "saved",
      },
    });
    await vi.waitFor(() =>
      expect(preview.getComparison().get(resume.id)?.phase).toBe("ready"),
    );
    expect(preview.getComparison().get(resume.id)?.output).toMatchObject({
      url: left?.url,
      revision: head.revision,
      targetPages: 1,
    });

    preview.observe(
      { ...state, head: { ...next, generation: next.generation + 1 } },
      false,
    );
    expect(preview.getComparison().size).toBe(0);
  } finally {
    preview.dispose();
  }
});

it("leaves a draft pending, not updating, when a saved job finishes while its text is edited", async () => {
  const { preview, state, resume, name } = setup();
  const draft = {
    workspaceId: state.head.workspaceId,
    generation: 1,
    baselineRevision: 1,
    draftId: "wording",
    draftVersion: 1,
    scope: `resume-wording/${resume.id}`,
    baseline: resume.overrides,
    values: { [name.id]: "Customized" },
  };
  try {
    preview.setVisible(true);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    expect(worker.jobs[0].draft).toBeNull();
    expect(preview.getSnapshot().phase).toBe("updating");
    preview.interaction(true, false);
    preview.observe({ ...state, draft }, true);
    finish(worker, worker.jobs[0], "saved");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().saved?.tag.fingerprint).toBe("saved"),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.jobs).toHaveLength(1);
    expect(preview.getSnapshot().phase).toBe("pending");
    preview.update();
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(worker.jobs[1].draft?.version).toBe(1);
  } finally {
    preview.dispose();
  }
});

it("waits for Update preview while Live preview is off and resumes pending output when it is turned on", async () => {
  const { preview, state, resume, name, controller } = setup();
  const draft = {
    workspaceId: state.head.workspaceId,
    generation: 1,
    baselineRevision: 1,
    draftId: "layout-off",
    draftVersion: 1,
    scope: `resume-wording/${resume.id}`,
    baseline: resume.overrides,
    values: { [name.id]: "Manual" },
  };
  PreviewWorker.instance = undefined!;
  try {
    preview.configure(resume.id, true, false, controller, false);
    preview.setVisible(true);
    preview.observe({ ...state, draft }, true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(PreviewWorker.instance).toBeUndefined();
    expect(preview.getSnapshot().phase).toBe("pending");
    preview.update();
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    expect(worker.jobs[0].draft?.version).toBe(1);
    finish(worker, worker.jobs[0], "draft");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    await vi.advanceTimersByTimeAsync(1000);
    // The saved PDF behind the draft also waits while Live preview is off.
    expect(worker.jobs).toHaveLength(1);
    vi.mocked(controller.getSnapshot).mockReturnValue({ ...state, draft });
    preview.configure(resume.id, true, true, controller, true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(worker.jobs[1].draft).toBeNull();
  } finally {
    preview.dispose();
  }
});

/** Download once in Manual mode, then Save only a custom filename. */
async function renamedInManualMode() {
  const context = setup();
  const { preview, state, resume, controller } = context;
  const urls = vi.spyOn(URL, "createObjectURL");
  preview.configure(resume.id, false, false, controller, false);
  preview.setVisible(true);
  const download = vi.fn();
  preview.requestSaved("download", download);
  await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
  const worker = PreviewWorker.instance;
  finish(worker, worker.jobs[0], "same");
  await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  const { saved, candidate } = preview.getSnapshot();
  preview.promote(candidate!);
  expect(saved).toMatchObject({ fileName: "Saved-Resume.pdf", revision: 1 });
  const head = structuredClone(state.head);
  head.revision = 2;
  head.document.resumes[0].pdfFilename = { mode: "custom", base: "Renamed" };
  vi.mocked(controller.getSnapshot).mockReturnValue({ ...state, head });
  preview.observe({ ...state, head }, false);
  // The link has nothing to offer until the check ends; the viewer keeps its PDF.
  expect(preview.getSnapshot()).toMatchObject({
    saved: null,
    directDownload: true,
    displayed: saved,
  });
  await vi.advanceTimersByTimeAsync(300);
  await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
  expect(worker.jobs[1]).toMatchObject({
    inspect: true,
    reuse: { saved: "same" },
  });
  expect(preview.getSnapshot()).toMatchObject({
    saved: null,
    displayed: saved,
  });
  return { ...context, worker, saved: saved!, urls, download };
}

it("restores the direct link under a new filename when the retained PDF still matches", async () => {
  const { preview, worker, saved, urls } = await renamedInManualMode();
  try {
    worker.reply({
      kind: "ready",
      result: {
        id: worker.jobs[1].id,
        fingerprint: "same",
        targetPages: 2,
        template: "yabuki-reference@2.0.0",
        reuse: "saved",
      },
    });
    const renamed = {
      url: saved.url,
      bytes: saved.bytes,
      fileName: "Renamed.pdf",
      // The bytes keep the revision they were rendered at.
      revision: 1,
    };
    await vi.waitFor(() =>
      expect(preview.getSnapshot()).toMatchObject({
        saved: renamed,
        displayed: renamed,
        candidate: null,
        phase: "idle",
      }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.jobs).toHaveLength(2);
    expect(urls).toHaveBeenCalledTimes(1);
  } finally {
    preview.dispose();
  }
});

it("keeps the direct link unavailable after a mismatch until Update preview prepares the PDF", async () => {
  const { preview, worker, saved } = await renamedInManualMode();
  try {
    // An Update pressed during the check still compiles afterwards.
    worker.reply({ kind: "inspected", id: worker.jobs[1].id });
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.jobs).toHaveLength(2);
    expect(preview.getSnapshot()).toMatchObject({
      saved: null,
      displayed: saved,
    });
    preview.update();
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    expect(worker.jobs[2].inspect).toBe(false);
    finish(worker, worker.jobs[2], "next");
    await vi.waitFor(() =>
      expect(preview.getSnapshot()).toMatchObject({
        saved: { fileName: "Renamed.pdf", revision: 2 },
        directDownload: true,
      }),
    );
  } finally {
    preview.dispose();
  }
});

it("compiles once for an Update or download requested while the reuse check runs", async () => {
  for (const action of ["update", "download"] as const) {
    const { preview, worker, download } = await renamedInManualMode();
    try {
      if (action === "update") preview.update();
      else preview.requestSaved("download", download);
      worker.reply({ kind: "inspected", id: worker.jobs[1].id });
      await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
      expect(worker.jobs[2].inspect).toBe(false);
      finish(worker, worker.jobs[2], "next");
      await vi.waitFor(() =>
        expect(preview.getSnapshot().saved?.fileName).toBe("Renamed.pdf"),
      );
      expect(download).toHaveBeenCalledTimes(action === "update" ? 1 : 2);
    } finally {
      preview.dispose();
    }
  }
});

it("rechecks the retained PDF in an editor without dropping its pending update", async () => {
  const { preview, state, resume, controller } = setup();
  try {
    preview.configure(resume.id, true, false, controller, false);
    preview.setVisible(true);
    preview.requestSaved("download", vi.fn());
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    finish(worker, worker.jobs[0], "same");
    await vi.waitFor(() => expect(preview.getSnapshot().saved).toBeTruthy());
    preview.promote(preview.getSnapshot().candidate!);
    const head = structuredClone(state.head);
    head.revision = 2;
    preview.observe({ ...state, head }, false);
    await vi.advanceTimersByTimeAsync(300);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(worker.jobs[1].inspect).toBe(true);
    worker.reply({ kind: "inspected", id: worker.jobs[1].id });
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.jobs).toHaveLength(2);
    expect(preview.getSnapshot().phase).toBe("pending");
  } finally {
    preview.dispose();
  }
});

it("names a queued download from the head that satisfies it, and refuses a capture whose filename changed", async () => {
  const { preview, state, resume, controller } = setup();
  const download = vi.fn();
  try {
    const capture = preview.requestCapture(controller, state.head, resume.id);
    preview.requestSaved("download", download);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    const head = structuredClone(state.head);
    head.revision = 2;
    // The checkbox does not rename the capture, so its review still holds.
    head.document.resumes[0].appendVersionCaptureDate = true;
    preview.observe({ ...state, head }, false);
    expect(preview.getSnapshot().actions).toContain("capture");
    const renamed = structuredClone(head);
    renamed.revision = 3;
    renamed.document.resumes[0].pdfFilename = { mode: "custom", base: "New" };
    preview.observe({ ...state, head: renamed }, false);
    await expect(capture).rejects.toThrow(/changed/);
    finish(worker, worker.jobs[0], "stale");
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    finish(worker, worker.jobs[1], "saved");
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "New.pdf", revision: 3 }),
    );
  } finally {
    preview.dispose();
  }
});

/** Open a Wording draft, optionally at a later version. */
function wordingDraft(
  { state, resume, name }: ReturnType<typeof setup>,
  draftVersion = 1,
) {
  return {
    ...state,
    draft: {
      workspaceId: state.head.workspaceId,
      generation: 1,
      baselineRevision: 1,
      draftId: "wording",
      draftVersion,
      scope: `resume-wording/${resume.id}`,
      baseline: resume.overrides,
      values: { [name.id]: `Draft ${draftVersion}` },
    },
  };
}

/** Finish the saved PDF an open editor renders first, leaving it staged. */
async function stagedSaved() {
  const context = setup();
  const { preview } = context;
  preview.setVisible(true);
  await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
  const worker = PreviewWorker.instance;
  finish(worker, worker.jobs[0], "saved");
  await vi.waitFor(() =>
    expect(preview.getSnapshot().candidate?.kind).toBe("saved"),
  );
  return { ...context, worker, saved: preview.getSnapshot().candidate! };
}

/** Compile and display the first draft version over the saved PDF. */
async function displayedDraft() {
  const context = await stagedSaved();
  const { preview, worker, saved } = context;
  preview.promote(saved);
  preview.observe(wordingDraft(context), true);
  await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
  finish(worker, worker.jobs[1], "draft-1");
  await vi.waitFor(() =>
    expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
  );
  const draft = preview.getSnapshot().candidate!;
  expect(preview.getSnapshot().verifiedDraft).toBeNull();
  preview.promote(draft);
  expect(preview.getSnapshot()).toMatchObject({ phase: "idle" });
  expect(preview.getSnapshot().displayed).toBe(draft);
  expect(preview.getSnapshot().verifiedDraft).toBe(draft);
  return { ...context, draft };
}

/** Report that a draft renders to the retained saved PDF. */
function matchSaved(worker: PreviewWorker, request: PreviewRequest) {
  expect(request.reuse.saved).toBe("saved");
  worker.reply({
    kind: "ready",
    result: {
      id: request.id,
      fingerprint: "saved",
      targetPages: 2,
      template: "yabuki-reference@2.0.0",
      reuse: "saved",
    },
  });
}

it("does not verify a saved PDF that finishes rendering after the draft started compiling", async () => {
  const context = await stagedSaved();
  const { preview, worker, saved } = context;
  try {
    preview.observe(wordingDraft(context), true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    expect(worker.jobs[1].draft?.version).toBe(1);
    preview.promote(saved);
    expect(preview.getSnapshot()).toMatchObject({
      displayed: saved,
      verifiedDraft: null,
      phase: "updating",
    });
    finish(worker, worker.jobs[1], "draft-1");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    const draft = preview.getSnapshot().candidate!;
    preview.promote(draft);
    expect(preview.getSnapshot().verifiedDraft).toBe(draft);
  } finally {
    preview.dispose();
  }
});

it("drops draft verification on an edit and a failed refresh, and restores it after Retry", async () => {
  const context = await displayedDraft();
  const { preview, worker, draft } = context;
  try {
    preview.observe(wordingDraft(context, 2), true);
    expect(preview.getSnapshot()).toMatchObject({
      displayed: draft,
      verifiedDraft: null,
      phase: "pending",
    });
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    worker.reply({
      kind: "failed",
      id: worker.jobs[2].id,
      message: "Render interrupted",
      log: "",
    });
    await vi.waitFor(() => expect(preview.getSnapshot().phase).toBe("failed"));
    expect(preview.getSnapshot()).toMatchObject({
      displayed: draft,
      verifiedDraft: null,
    });
    preview.update();
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(4));
    finish(worker, worker.jobs[3], "draft-2");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    const next = preview.getSnapshot().candidate!;
    preview.promote(next);
    expect(preview.getSnapshot().verifiedDraft).toBe(next);
    expect(next.url).not.toBe(draft.url);

    // Another tab's Save changes the content behind the same draft.
    const state = wordingDraft(context, 2);
    preview.observe({ ...state, head: { ...state.head, revision: 2 } }, true);
    expect(preview.getSnapshot()).toMatchObject({
      displayed: next,
      verifiedDraft: null,
    });
  } finally {
    preview.dispose();
  }
});

it("leaves no verified draft after the viewer fails or the draft is blocked", async () => {
  const context = await displayedDraft();
  const { preview, worker, draft } = context;
  try {
    preview.observe(wordingDraft(context, 2), true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    finish(worker, worker.jobs[2], "draft-2");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    preview.viewerFailed(preview.getSnapshot().candidate!, "Unreadable PDF");
    expect(preview.getSnapshot()).toMatchObject({
      displayed: draft,
      verifiedDraft: null,
      phase: "failed",
    });
    preview.observe(wordingDraft(context, 3), true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(4));
    worker.reply({ kind: "blocked", id: worker.jobs[3].id, issues: [] });
    await vi.waitFor(() => expect(preview.getSnapshot().phase).toBe("blocked"));
    expect(preview.getSnapshot()).toMatchObject({
      displayed: draft,
      verifiedDraft: null,
    });
  } finally {
    preview.dispose();
  }
});

it("drops draft verification when a discarded draft gives way to the saved PDF", async () => {
  const { preview, state, saved } = await displayedDraft();
  try {
    preview.observe(state, false);
    expect(preview.getSnapshot().verifiedDraft).toBeNull();
    preview.promote(preview.getSnapshot().candidate!);
    expect(preview.getSnapshot()).toMatchObject({
      displayed: { url: saved.url, kind: "saved" },
      verifiedDraft: null,
      phase: "idle",
    });
  } finally {
    preview.dispose();
  }
});

it("keeps the verified draft when only the saved download fails", async () => {
  const context = setup();
  const { preview, controller, resume } = context;
  try {
    // In Manual mode the saved PDF is not prepared behind the draft.
    preview.configure(resume.id, true, false, controller, false);
    preview.setVisible(true);
    preview.observe(wordingDraft(context), true);
    preview.update();
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    finish(worker, worker.jobs[0], "draft-1");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    const draft = preview.getSnapshot().candidate!;
    preview.promote(draft);
    preview.requestSaved("download", vi.fn());
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    worker.reply({
      kind: "failed",
      id: worker.jobs[1].id,
      message: "Render interrupted",
      log: "",
    });
    await vi.waitFor(() =>
      expect(preview.getSnapshot().savedFailure).toBeTruthy(),
    );
    expect(preview.getSnapshot().verifiedDraft).toBe(draft);
  } finally {
    preview.dispose();
  }
});

it("verifies reused saved bytes for a matching draft, on screen or staged again", async () => {
  const context = await stagedSaved();
  const { preview, worker, saved } = context;
  const urls = vi.spyOn(URL, "createObjectURL");
  const matching = {
    displayed: { url: saved.url, bytes: saved.bytes, kind: "saved" },
    matchesSaved: true,
    phase: "idle",
  };
  try {
    preview.promote(saved);
    expect(preview.getSnapshot().verifiedDraft).toBeNull();
    preview.observe(wordingDraft(context), true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    matchSaved(worker, worker.jobs[1]);
    await vi.waitFor(() =>
      expect(preview.getSnapshot()).toMatchObject(matching),
    );
    expect(preview.getSnapshot().verifiedDraft).toBe(
      preview.getSnapshot().displayed,
    );
    expect(urls).not.toHaveBeenCalled();

    preview.observe(wordingDraft(context, 2), true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    finish(worker, worker.jobs[2], "draft-2");
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("draft"),
    );
    preview.promote(preview.getSnapshot().candidate!);
    expect(urls).toHaveBeenCalledTimes(1);

    preview.observe(wordingDraft(context, 3), true);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(4));
    matchSaved(worker, worker.jobs[3]);
    await vi.waitFor(() =>
      expect(preview.getSnapshot().candidate?.kind).toBe("saved"),
    );
    expect(preview.getSnapshot().verifiedDraft).toBeNull();
    preview.promote(preview.getSnapshot().candidate!);
    expect(preview.getSnapshot()).toMatchObject(matching);
    expect(preview.getSnapshot().verifiedDraft).toBe(
      preview.getSnapshot().displayed,
    );
    expect(urls).toHaveBeenCalledTimes(1);
  } finally {
    preview.dispose();
  }
});

it("renders trials after other PDF work without touching the pane or saved PDF", async () => {
  const { preview, state, resume, controller } = setup();
  const abort = new AbortController();
  try {
    preview.configure(resume.id, false, false, controller, false);
    const before = preview.getSnapshot();
    const trial = (marginTop: number, signal = abort.signal) =>
      preview.requestTrial(
        controller,
        state.head,
        { ...resume, layout: { ...resume.layout, marginTop } },
        signal,
      );
    const first = trial(15);
    const second = trial(16);
    await vi.waitFor(() => expect(PreviewWorker.instance.jobs).toHaveLength(1));
    const worker = PreviewWorker.instance;
    expect(worker.jobs[0].reuse).toEqual({});
    const deliver = vi.fn();
    preview.requestSaved("download", deliver);
    finish(worker, worker.jobs[0], "trial");
    await expect(first).resolves.toHaveLength(4);
    expect(preview.getSnapshot()).toMatchObject({
      saved: before.saved,
      displayed: before.displayed,
      candidate: before.candidate,
    });
    // The download requested meanwhile runs before the queued trial.
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(2));
    finish(worker, worker.jobs[1], "saved");
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce());
    expect(deliver.mock.calls[0][0].tag.fingerprint).toBe("saved");
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(3));
    finish(worker, worker.jobs[2], "trial-2");
    await expect(second).resolves.toHaveLength(4);
    expect(preview.currentSaved()?.tag.fingerprint).toBe("saved");

    const canceled = new AbortController();
    const active = trial(17, canceled.signal);
    const queued = trial(18, canceled.signal);
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(4));
    canceled.abort();
    await expect(active).rejects.toThrow("Trial canceled");
    await expect(queued).rejects.toThrow("Trial canceled");
    expect(worker.stopped).toContain(worker.jobs[3].id);
  } finally {
    abort.abort();
    preview.dispose();
  }
});

it("rejects a trial when its workspace is replaced", async () => {
  const { preview, state, resume, controller } = setup();
  try {
    preview.configure(resume.id, false, false, controller, false);
    const trial = preview.requestTrial(
      controller,
      state.head,
      resume,
      new AbortController().signal,
    );
    const rejected = expect(trial).rejects.toThrow();
    state.head = { ...state.head, generation: 2 };
    preview.observe(state, false);
    await rejected;
  } finally {
    preview.dispose();
  }
});
