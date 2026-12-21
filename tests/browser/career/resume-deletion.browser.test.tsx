import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { createResume } from "@/lib/career/resumes";
import type { CareerController } from "@/stores/career/controller";
import { CareerStorage, CareerStorageError } from "@/stores/career/persistence";
import { previewPdf } from "@/tests/fixtures/pdf";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import {
  controllerOwner,
  prepareVersion,
  setupCareerTests,
  storage,
} from "@/tests/support/browser/career";

setupCareerTests();
afterEach(() => vi.restoreAllMocks());

/** Saved workspace with one resume and a version per title, oldest first. */
async function seed(...titles: string[]) {
  const { document, resume } = showcaseWorkspace();
  const owner = await storage();
  await owner.load(document);
  const capture = async (title: string) => {
    const version = await prepareVersion(await owner.load(), resume.id, title);
    await owner.captureVersion(version);
    return version.request.operationId;
  };
  for (const title of titles) await capture(title);
  const controller = await controllerOwner();
  return { owner, capture, controller, resume };
}

const resumeIds = (controller: CareerController) =>
  controller.getSnapshot().head!.document.resumes.map(({ id }) => id);

async function storedPdfs(owner: CareerStorage) {
  return Promise.all(
    (await owner.listVersions()).map(async (version) => {
      const pdf = (await owner.versionPart(version, "pdf")) as Blob;
      return new Uint8Array(await pdf.arrayBuffer());
    }),
  );
}

it("deletes the reviewed bundle, restores its exact versions, and reviews Redo only after a change", async () => {
  const { owner, capture, controller, resume } = await seed("first", "second");
  const listed = await owner.listVersions();
  const pdfs = await storedPdfs(owner);
  expect(pdfs).toContainEqual(previewPdf("first"));

  await controller.reviewResumeDeletion(resume.id);
  expect(controller.getSnapshot().resumeReview).toMatchObject({
    mode: "delete",
    status: "ready",
    review: { impact: { versions: listed.map((v) => v.versionId).sort() } },
  });

  // Another tab swaps one version for another, so the count alone looks current.
  const { workspaceId, generation, revision } = await owner.load();
  await owner.deleteVersion({
    ...listed[0],
    workspaceId,
    generation,
    revision,
  });
  const added = await capture("third");
  expect(await controller.confirmResumeDeletion()).toBe(false);
  const renewed = controller.getSnapshot().resumeReview;
  expect(renewed?.message).toMatch(/Review the deletion again/);
  expect(renewed?.review?.impact.versions).toContain(added);
  expect(resumeIds(controller)).toEqual([resume.id]);

  const current = await owner.listVersions();
  expect(await controller.confirmResumeDeletion()).toBe(true);
  expect(resumeIds(controller)).toEqual([]);
  expect(await owner.listVersions()).toEqual([]);

  expect(await controller.history("undo")).toBe(true);
  expect(controller.getSnapshot().head?.document.resumes).toEqual([resume]);
  expect(await owner.listVersions()).toEqual(current);
  expect(await storedPdfs(owner)).toContainEqual(previewPdf("third"));

  // The same versions need no second review.
  expect(await controller.history("redo")).toBe(true);
  expect(controller.getSnapshot().resumeReview).toBeNull();
  expect(await owner.listVersions()).toEqual([]);
  expect(await controller.history("undo")).toBe(true);
  expect(await owner.listVersions()).toEqual(current);

  await capture("fourth");
  expect(await controller.history("redo")).toBe(false);
  expect(controller.getSnapshot().resumeReview).toMatchObject({
    mode: "redo",
    status: "ready",
  });
  await controller.closeResumeReview();
  expect(resumeIds(controller)).toEqual([resume.id]);
  expect(controller.getSnapshot().redoCount).toBe(1);
});

it("reviews Undo of a creation that gained a version, including one captured during the check", async () => {
  const { owner, controller, resume } = await seed();
  const copy = { ...resume, id: "copy", name: "Copy" };
  expect(await controller.command("resume/copy", copy)).toBe(true);

  // Without versions or links, Undo and Redo stay immediate.
  expect(await controller.history("undo")).toBe(true);
  expect(resumeIds(controller)).toEqual([resume.id]);
  expect(await controller.history("redo")).toBe(true);

  const { reviewResumeDeletion } = CareerStorage.prototype;
  vi.spyOn(
    CareerStorage.prototype,
    "reviewResumeDeletion",
  ).mockImplementationOnce(async function (this: CareerStorage, scope) {
    const review = await reviewResumeDeletion.call(this, scope);
    await owner.captureVersion(
      await prepareVersion(await owner.load(), "copy", "raced"),
    );
    return review;
  });
  expect(await controller.history("undo")).toBe(false);
  expect(controller.getSnapshot().resumeReview).toMatchObject({
    mode: "undo",
    name: "Copy",
    review: { impact: { versions: [expect.any(String)], undo: true } },
  });
  await controller.closeResumeReview();
  expect(resumeIds(controller)).toEqual([resume.id, "copy"]);
  expect(controller.getSnapshot().undoCount).toBe(1);

  const listed = await owner.listVersions();
  expect(await controller.history("undo")).toBe(false);
  expect(await controller.confirmResumeDeletion()).toBe(true);
  expect(resumeIds(controller)).toEqual([resume.id]);
  expect(await owner.listVersions()).toEqual([]);
  expect(controller.getSnapshot().undoCount).toBe(0);
  expect(await controller.history("redo")).toBe(true);
  expect(resumeIds(controller)).toEqual([resume.id, "copy"]);
  expect(await owner.listVersions()).toEqual(listed);
  expect(await storedPdfs(owner)).toEqual([previewPdf("raced")]);
});

it("retries an unconfirmed deletion with the same request and cancels one the user closes", async () => {
  const { owner, controller, resume } = await seed("kept");
  const requests: unknown[] = [];
  const { resumeOperation } = CareerStorage.prototype;
  const lose = (applied: boolean) =>
    vi
      .spyOn(CareerStorage.prototype, "resumeOperation")
      .mockImplementationOnce(async function (
        this: CareerStorage,
        request,
        mode,
      ) {
        requests.push(request);
        if (applied) await resumeOperation.call(this, request, mode);
        throw new CareerStorageError("offline", "lost response");
      })
      .mockImplementationOnce(function (this: CareerStorage, request, mode) {
        requests.push(request);
        return resumeOperation.call(this, request, mode);
      });

  lose(false);
  await controller.reviewResumeDeletion(resume.id);
  expect(await controller.confirmResumeDeletion()).toBe(false);
  expect(controller.getSnapshot().resumeReview?.status).toBe("unconfirmed");
  await controller.closeResumeReview();
  expect(resumeIds(controller)).toEqual([resume.id]);
  await expect(
    owner.resumeOperation(requests[0] as never, "commit"),
  ).rejects.toThrow(/retired/);
  expect(await owner.listVersions()).toHaveLength(1);

  vi.restoreAllMocks();
  requests.length = 0;
  lose(true);
  await controller.reviewResumeDeletion(resume.id);
  expect(await controller.confirmResumeDeletion()).toBe(false);
  expect(await controller.confirmResumeDeletion()).toBe(true);
  expect(requests[1]).toEqual(requests[0]);
  expect(resumeIds(controller)).toEqual([]);
  expect(await controller.history("undo")).toBe(true);
  expect(await owner.listVersions()).toHaveLength(1);
});

it("retires deleted versions once no tab can undo the deletion", async () => {
  const { owner, controller, resume } = await seed("private");
  const retained = () => owner.resumeDeletions();
  await controller.reviewResumeDeletion(resume.id);
  expect(await controller.confirmResumeDeletion()).toBe(true);

  // A second tab starting now must leave this tab's Undo intact.
  const other = await controllerOwner();
  expect(await retained()).toHaveLength(1);
  await other.dispose();
  expect(await controller.history("undo")).toBe(true);
  expect(await retained()).toHaveLength(0);

  expect(await controller.history("redo")).toBe(true);
  expect(await controller.history("undo")).toBe(true);
  const { summary } = controller.getSnapshot().head!.document;
  expect(await controller.history("redo")).toBe(true);
  expect(await retained()).toHaveLength(1);
  await controller.dispose();

  // A later start finds no owner for the deletion and removes its payloads.
  const next = await controllerOwner();
  expect(await retained()).toHaveLength(0);
  expect(next.getSnapshot().head?.document.summary).toEqual(summary);
  expect(next.getSnapshot().undoCount).toBe(0);
});

it("shows exact impact, returns focus on Cancel, and moves it to the next resume on success", async () => {
  await page.viewport(390, 844);
  const { document, resume } = showcaseWorkspace();
  resume.name = `Portfolio ${"for a very long application name ".repeat(4)}`;
  document.resumes.push({ ...createResume(document, "en-US"), name: "Next" });
  const owner = await storage();
  await owner.load(document);
  for (const title of ["first", "second"])
    await owner.captureVersion(
      await prepareVersion(await owner.load(), resume.id, title),
    );
  const controller = await controllerOwner();
  window.history.replaceState(null, "", "?scope=resumes");
  await render(<CareerWorkspace controller={controller} />);
  const collection = page.getByRole("region", { name: "Resume collection" });
  const actions = collection.getByRole("button", {
    name: /^Actions for Portfolio/,
  });
  const open = async () => {
    await actions.click();
    await page.getByRole("menuitem", { name: "Delete resume" }).click();
  };
  const dialog = page.getByRole("dialog", { name: "Delete resume?" });
  await open();
  await expect
    .element(dialog)
    .toHaveTextContent(
      /Private versions2Version share URLs0Legacy latest PDF URLs0Legacy pinned PDF URLs0.*Undo restores the resume and its private versions\. Revoked URLs stay revoked\. Sharing again creates a fresh URL\./,
    );
  const box = dialog.element();
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
  const [cancel, confirm] = ["Cancel", "Delete resume"].map((name) =>
    dialog.getByRole("button", { name, exact: true }),
  );
  expect(confirm.element().getBoundingClientRect().right).toBeGreaterThan(
    cancel.element().getBoundingClientRect().right,
  );
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(actions).toHaveFocus();

  await open();
  await confirm.click();
  await expect.element(actions).not.toBeInTheDocument();
  await expect
    .element(collection.getByRole("button", { name: "Actions for Next" }))
    .toHaveFocus();
});
