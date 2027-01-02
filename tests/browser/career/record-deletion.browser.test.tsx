import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { createCareerDocument, createEntry } from "@/lib/career/model";
import {
  type CareerRecordTarget,
  reviewRecordDeletion,
} from "@/lib/career/record-deletion";
import { RECORD_UNDO_LEASE_MS } from "@/stores/career/persistence";
import {
  controllerOwner,
  setupCareerTests,
  storage,
} from "@/tests/support/browser/career";

setupCareerTests();

it("keeps archived sections in saved order and closes an open entry with heading focus after Delete", async () => {
  const controller = await controllerOwner();
  const [section, other] = controller.getSnapshot().head!.document.sections;
  await controller.setRecordArchived({ kind: "section", id: other.id }, true);
  const entry = { ...createEntry(section.kind), name: "Role to delete" };
  expect(
    await controller.command(`new-entry/${section.id}/${entry.id}`, entry),
  ).toBe(true);
  await page.viewport(1280, 900);
  await render(<CareerWorkspace controller={controller} />);
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  const main = page.getByRole("main");
  await expect
    .element(main.getByRole("button", { name: "Open section" }))
    .toBeVisible();
  const order = controller
    .getSnapshot()
    .head!.document.sections.map(({ id }) => id);
  for (const surface of [nav, main])
    expect(
      Array.from(
        surface.element().querySelectorAll<HTMLElement>("[data-career-row]"),
        (row) => row.dataset.careerRow!,
      ).filter((id) => order.includes(id)),
    ).toEqual(order);

  await nav.getByRole("button", { name: section.name, exact: true }).click();
  await main.getByRole("button", { name: entry.name, exact: true }).click();
  await main
    .getByRole("button", { name: `Actions for ${entry.name}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Delete entry" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect
    .element(dialog.getByRole("button", { name: "Cancel" }))
    .toHaveFocus();
  await expect
    .element(dialog.getByText("No editable resumes are affected."))
    .toBeVisible();
  await dialog
    .getByRole("button", { name: "Delete entry", exact: true })
    .click();
  await expect
    .poll(() => window.location.pathname)
    .toBe(`/app/list/${section.id}`);
  await expect
    .element(main.getByRole("heading", { name: section.name, exact: true }))
    .toHaveFocus();
  await expect
    .element(main.getByRole("button", { name: entry.name, exact: true }))
    .not.toBeInTheDocument();
});

it("retains a prepared entry draft when another tab archives its section, then saves after Restore", async () => {
  const author = await controllerOwner();
  const section = author.getSnapshot().head!.document.sections[0];
  const entry = { ...createEntry(section.kind), name: "Saved role" };
  expect(
    await author.command(`new-entry/${section.id}/${entry.id}`, entry),
  ).toBe(true);
  author.open(`entry/${entry.id}`);
  author.change({ ...entry, name: "Recovered edit" });
  await author.flushRecovery();
  const other = await controllerOwner();
  expect(
    await other.setRecordArchived({ kind: "section", id: section.id }, true),
  ).toBe(true);
  expect(await author.save()).toBe(false);
  expect(author.getSnapshot().saveStatus).toEqual({
    kind: "failed",
    reason: "archived",
  });
  expect(author.getSnapshot().draft?.values).toMatchObject({
    name: "Recovered edit",
  });
  const disk = await storage();
  expect(await disk.drafts()).toEqual([
    expect.objectContaining({
      values: expect.objectContaining({ name: "Recovered edit" }),
    }),
  ]);
  expect(
    await other.setRecordArchived({ kind: "section", id: section.id }, false),
  ).toBe(true);
  await author.refresh();
  expect(await author.save()).toBe(true);
  expect((await disk.load()).document.sections[0].entries[0].name).toBe(
    "Recovered edit",
  );
});

it("recovers a lost acknowledgment and expired Undo claim through real IndexedDB", async () => {
  const disk = await storage();
  const head = await disk.load(createCareerDocument());
  const target = { kind: "section", id: head.document.sections[0].id } as const;
  const { request, inverse } = (await reviewRecordDeletion(
    head,
    target,
    crypto.randomUUID(),
  ))!;
  await disk.prepareRecordDeletion({ request, inverse });
  await disk.recordOperation(request, "first");
  expect(await disk.claimRecordUndo(request.operationId, "abandoned")).toBe(
    true,
  );
  expect(await disk.claimRecordUndo(request.operationId, "second")).toBe(false);
  expect(await disk.finishRecordUndo(request.operationId, "second")).toBe(
    false,
  );
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.now() + RECORD_UNDO_LEASE_MS + 1);
    const recovered = await controllerOwner();
    expect(recovered.getSnapshot().undoCount).toBe(1);
    expect(await disk.recordDeletionAttempts()).toEqual([]);
    expect(await disk.finishRecordUndo(request.operationId, "abandoned")).toBe(
      false,
    );
    const other = await controllerOwner();
    expect(other.getSnapshot().undoCount).toBe(0);
    expect(await recovered.history("undo")).toBe(true);
    expect((await disk.load()).document).toEqual(head.document);
    expect(await recovered.history("redo")).toBe(true);
    expect(
      (await disk.load()).document.sections.some(({ id }) => id === target.id),
    ).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("retires a guest retry with a missing receipt after an unrelated Save and fences delayed copies", async () => {
  const disk = await storage();
  const head = await disk.load(createCareerDocument());
  const target: CareerRecordTarget = {
    kind: "section",
    id: head.document.sections[0].id,
  };
  const { request, inverse } = (await reviewRecordDeletion(
    head,
    target,
    crypto.randomUUID(),
  ))!;
  await disk.prepareRecordDeletion({ request, inverse });
  const controller = await controllerOwner();
  expect(
    await controller.command("summary", {
      ...head.document.summary,
      wording: { "en-US": "Concurrent" },
    }),
  ).toBe(true);
  const advanced = await disk.load();
  expect(await disk.recordOperationStatus(request)).toBe("unknown");
  await expect(disk.recordOperation(request, "retry")).rejects.toMatchObject({
    code: "conflict",
  });
  expect((await disk.recordOperation(request, "retire")).status).toBe(
    "cancelled",
  );
  await disk.pruneCompleted(0, 0);
  await expect(disk.recordOperation(request, "first")).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(disk.recordOperation(request, "retry")).rejects.toMatchObject({
    code: "conflict",
  });
  expect(await disk.load()).toEqual(advanced);
});
