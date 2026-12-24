import { expect, it } from "vitest";

import { openAccountBackend } from "@/stores/career/account-backend";
import {
  type CareerHead,
  deleteAccountStorage,
} from "@/stores/career/persistence";
import { LivePreview } from "@/stores/output/live-preview";
import { previewPdf } from "@/tests/fixtures/pdf";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import {
  controllerOwner,
  prepareVersion as prepare,
  request,
  setupCareerTests,
  storage,
  summaryDraft,
} from "@/tests/support/browser/career";

setupCareerTests();

it("stops capture before rendering with an unresolved draft or a tab-only Save", async () => {
  const { document, resume } = showcaseWorkspace();
  const owner = await storage();
  await owner.load(document);
  const controller = await controllerOwner();
  const preview = new LivePreview();
  controller.open("summary");
  controller.change({ ...document.summary, wording: { "en-US": "Unsaved" } });
  const create = () =>
    controller.createVersion(resume.id, preview, () => {}, "Title");
  await expect(create()).rejects.toThrow(/Finish saving/);
  expect(await controller.save(true)).toBe(true);
  await expect(create()).rejects.toThrow(/Tab-only/);
  expect(await owner.listVersions()).toEqual([]);
});

it("upgrades both guest slots without changing content, rotates their versions and preserves recovery", async () => {
  const { document } = showcaseWorkspace();
  const legacy = {
    document,
    workspaceId: crypto.randomUUID(),
    revision: 2,
    generation: 1,
  };
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("verso-local", 1);
    open.onupgradeneeded = () => {
      for (const key of [
        "heads",
        "previous",
        "drafts",
        "preferences",
        "operations",
      ]) {
        const store = open.result.createObjectStore(key);
        if (key === "heads" || key === "previous") store.put(legacy, "guest");
        if (key === "drafts") {
          const draft = summaryDraft(legacy);
          store.put(draft, draft.draftId);
        }
      }
    };
    open.onsuccess = () => {
      open.result.close();
      resolve();
    };
    open.onerror = () => reject(open.error);
  });
  const first = await storage();
  const second = await storage();
  const head = await first.load();
  expect(head.document).toEqual(document);
  expect(head.collectionId).not.toBe((await second.previous())?.collectionId);
  const prepared = await prepare(head);
  await Promise.all([
    first.captureVersion(prepared),
    second.captureVersion(prepared),
  ]);
  const versions = await first.listVersions();
  expect(versions).toHaveLength(1);
  const [version] = versions;
  expect(version).not.toHaveProperty("snapshot");
  const pdf = await second.versionPart(version, "pdf");
  if (!(pdf instanceof Blob)) throw new Error("Expected original Blob");
  expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(previewPdf());
  expect(await first.versionPart(version, "snapshot")).toBe(prepared.snapshot);
  const changed = await second.replace(head);
  expect(await first.listVersions()).toEqual([]);
  expect(await first.versionPart(version, "pdf")).toBeUndefined();
  const restored = await first.replace(changed);
  expect(await first.listVersions()).toEqual(versions);
  await expect(first.captureVersion(await prepare(head))).rejects.toThrow(
    /changed/,
  );
  expect(await first.drafts()).toHaveLength(1);
  await second.resetWorkspace(restored);
  expect(await first.listVersions()).toEqual([]);
});

it("allows an unrelated revision but fences a restored resume and rejects stale visible content", async () => {
  const { document, resume } = showcaseWorkspace();
  const first = await storage(),
    second = await storage();
  const head = await first.load(document);
  const save = async (
    head: CareerHead,
    scope: string,
    baseline: unknown,
    values: unknown,
  ) => {
    const edit = request(head, scope, baseline, values);
    await second.prepare(edit);
    return second.commit(edit.id);
  };
  const reviewed = await prepare(head);
  const next = await save(head, "resume/other", null, {
    ...resume,
    id: "other",
  });
  await first.captureVersion(reviewed);
  const scope = "resume/" + resume.id;
  await expect(save(next, scope, resume, null)).rejects.toThrow(/Review/);
  const { request: reviewedDeletion } =
    await second.reviewResumeDeletion(scope);
  const operationId = crypto.randomUUID();
  const { head: deleted } = await second.resumeOperation(
    { ...reviewedDeletion, operationId },
    "commit",
  );
  const { head: restored } = await second.resumeOperation(
    {
      kind: "resume-restore",
      workspaceId: reviewedDeletion.workspaceId,
      collectionId: reviewedDeletion.collectionId,
      generation: reviewedDeletion.generation,
      scope,
      operationId: crypto.randomUUID(),
      deletionId: operationId,
      revision: deleted.revision,
    },
    "commit",
  );
  await expect(first.captureVersion(await prepare(next))).rejects.toThrow(
    /changed/,
  );
  const fresh = await prepare(restored, resume.id);
  await save(
    restored,
    "resume-wording/" + resume.id,
    {},
    { [document.profile.fields[0].id]: "Different" },
  );
  await expect(first.captureVersion(fresh)).rejects.toThrow(/changed/);
  expect(await first.listVersions()).toHaveLength(1);
  expect(
    await first.versionPart((await first.listVersions())[0], "snapshot"),
  ).toContain("Ana Silva");
});

it("serializes two writers competing for the last version slot", async () => {
  const owner = await storage(),
    second = await storage();
  const prepared = await prepare(
    await owner.load(showcaseWorkspace().document),
  );
  const upload = () => ({
    ...prepared,
    request: { ...prepared.request, operationId: crypto.randomUUID() },
  });
  for (let i = 0; i < 19; i++) await owner.captureVersion(upload());
  const results = await Promise.allSettled([
    owner.captureVersion(upload()),
    second.captureVersion(upload()),
  ]);
  expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
  expect(
    results.find((item) => item.status === "rejected")?.reason.message,
  ).toContain("20 private versions");
  expect(await owner.listVersions()).toHaveLength(20);
});

it("checks lost account responses before retry, then retires an interrupted upload after reload", async () => {
  const head = await (await storage()).load(showcaseWorkspace().document);
  const prepared = await prepare(head);
  const { collectionId, resumeId } = prepared.request;
  const identity = {
    userId: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
  };
  const calls: string[] = [];
  let lost = true;
  const open = () =>
    openAccountBackend(identity, {
      fetch: async (_, init) => {
        const method = init!.method!;
        calls.push(method);
        if (method === "POST") {
          const body = init!.body as FormData;
          expect(JSON.parse(String(body.get("metadata")))).toEqual(
            prepared.request,
          );
          if (lost) throw new Error("lost response");
        }
        return Response.json({
          status:
            method === "PATCH"
              ? "unknown"
              : method === "POST"
                ? "committed"
                : "retired",
        });
      },
    });
  let backend = await open();
  try {
    await expect(backend.captureVersion!(prepared)).rejects.toThrow(
      /unconfirmed/,
    );
    lost = false;
    expect(await backend.reconcileVersion!(collectionId, resumeId)).toBe(
      "committed",
    );
    expect(calls).toEqual(["POST", "PATCH", "POST"]);
    prepared.request.operationId = crypto.randomUUID();
    lost = true;
    await expect(backend.captureVersion!(prepared)).rejects.toThrow(
      /unconfirmed/,
    );
    backend.close();
    backend = await open();
    expect(await backend.reconcileVersion!(collectionId, resumeId)).toBe(
      "retired",
    );
    expect(calls.slice(-3)).toEqual(["POST", "PATCH", "DELETE"]);
    expect(await backend.reconcileVersion!(collectionId, resumeId)).toBeNull();
  } finally {
    backend.close();
    await deleteAccountStorage(identity.userId);
  }
});

it("captures the reviewed filename, rejects a changed one and derives it for older requests", async () => {
  const { document, resume } = showcaseWorkspace();
  const owner = await storage();
  const first = await owner.load(document);
  const scope = `resume-details/${resume.id}`;
  const details = {
    name: resume.name,
    color: resume.color ?? "indigo",
    hanForms: "automatic",
  };
  const save = async (baseline: unknown, values: unknown) => {
    const edit = request(await owner.load(), scope, baseline, values);
    await owner.prepare(edit);
    return owner.commit(edit.id);
  };
  const automatic = await prepare(first, undefined, "Automatic");
  const stale = await prepare(first, undefined, "Stale");
  const older = await prepare(first, undefined, "Older");
  delete older.request.pdfBaseFilename;
  await owner.captureVersion(automatic);
  const custom = { ...details, pdfFilename: { mode: "custom", base: "Acme" } };
  const renamed = await save(details, custom);
  await expect(owner.captureVersion(stale)).rejects.toThrow(/changed/);
  // The same committed request is still a receipt after the rename.
  await owner.captureVersion(automatic);
  // A date-only change does not touch the reviewed base.
  const reviewed = await prepare(renamed, undefined, "Custom");
  await save(custom, { ...custom, appendVersionCaptureDate: true });
  await owner.captureVersion(reviewed);
  await owner.captureVersion(older);
  const bases = Object.fromEntries(
    (await owner.listVersions()).map((row) => [
      row.versionId,
      row.pdfBaseFilename,
    ]),
  );
  expect(bases).toEqual({
    [automatic.request.operationId]: automatic.request.pdfBaseFilename,
    [reviewed.request.operationId]: "Acme",
    [older.request.operationId]: "Acme",
  });
  expect(automatic.request.pdfBaseFilename).not.toBe("Acme");
});
