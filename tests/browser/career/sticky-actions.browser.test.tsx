import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { createEntry } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import type { CareerController } from "@/stores/career/controller";
import { CareerStorage } from "@/stores/career/persistence";
import {
  controllerOwner,
  setupCareerTests,
} from "@/tests/support/browser/career";

setupCareerTests();
afterEach(() => vi.restoreAllMocks());

const scroller = () =>
  document.querySelector<HTMLElement>("[data-workspace-scroll]")!;
const button = (name: string) =>
  page.getByRole("main").getByRole("button", { name, exact: true });
const rect = (element: Element) => element.getBoundingClientRect();
/** Footer that holds an action, and the card around it. */
const footerOf = (name: string) =>
  button(name).element().closest('[data-slot="card-footer"]')!;
const cardOf = (name: string) =>
  button(name).element().closest('[data-slot="card"]')!;
/** Distance from the footer's bottom edge to the visible bottom of the scroll area. */
const gapBelow = (name: string) =>
  rect(scroller()).bottom - rect(footerOf(name)).bottom;

async function open(
  controller: CareerController,
  scope: string,
  height = 600,
  width = 1280,
) {
  await page.viewport(width, height);
  window.history.replaceState({}, "", `?scope=${scope}`);
  await render(<CareerWorkspace controller={controller} />);
}

/** Commit enough experience entries for their list to be taller than the window. */
async function withEntries(controller: CareerController) {
  const section = controller
    .getSnapshot()
    .head!.document.sections.find((item) => item.kind === "experience")!;
  for (let index = 1; index <= 12; index++) {
    const entry = createEntry("experience");
    entry.name = `Role ${index}`;
    expect(
      await controller.command(`new-entry/${section.id}/${entry.id}`, entry),
    ).toBe(true);
  }
  return section.id;
}

async function withResume(controller: CareerController) {
  const { document } = controller.getSnapshot().head!;
  const resume = { ...createResume(document, "en-US"), name: "Application" };
  expect(await controller.command(`resume/${resume.id}`, resume)).toBe(true);
  return resume.id;
}

it("keeps Save on screen while a form scrolls, then rests it at the end of the card", async () => {
  const controller = await controllerOwner();
  await open(controller, `resume-layout/${await withResume(controller)}`);
  await expect.element(button("Save")).toBeInTheDocument();
  const header = cardOf("Save").querySelector('[data-slot="card-header"]')!;
  const end = scroller().scrollHeight - scroller().clientHeight;
  expect(end).toBeGreaterThan(600);

  for (let top = 0; top <= end; top += 40) {
    scroller().scrollTop = top;
    expect(rect(footerOf("Save")).top).toBeGreaterThanOrEqual(
      rect(header).bottom,
    );
  }
  scroller().scrollTop = end / 2;
  expect(gapBelow("Save")).toBeCloseTo(0, 0);
  scroller().scrollTop = end;
  expect(rect(footerOf("Save")).bottom).toBeCloseTo(
    rect(cardOf("Save")).bottom,
    0,
  );
});

it("lets the actions scroll away when the window is too short for them", async () => {
  const controller = await controllerOwner();
  await open(controller, `resume-layout/${await withResume(controller)}`, 400);
  await expect.element(button("Save")).toBeInTheDocument();
  expect(gapBelow("Save")).toBeLessThan(0);
});

it("keeps Save order on screen only while the order has changed", async () => {
  const controller = await controllerOwner();
  await open(controller, `list/${await withEntries(controller)}`);
  await expect.element(button("Move Role 2 up")).toBeInTheDocument();
  expect(gapBelow("Save order")).toBeLessThan(0);

  (button("Move Role 2 up").element() as HTMLElement).click();
  await expect.element(button("Save order")).toBeEnabled();
  scroller().scrollTop = 0;
  expect(gapBelow("Save order")).toBeCloseTo(0, 0);

  (button("Cancel order").element() as HTMLElement).click();
  // Cancel disables the button before the saved order returns.
  await expect
    .poll(() => {
      scroller().scrollTop = 0;
      return gapBelow("Save order");
    })
    .toBeLessThan(0);
});

it("leaves the list where it is when the first reorder starts an order draft", async () => {
  const controller = await controllerOwner();
  await open(controller, `list/${await withEntries(controller)}`);
  await expect.element(button("Move Role 8 up")).toBeInTheDocument();
  button("Move Role 8 up").element().scrollIntoView({ block: "center" });
  const start = scroller().scrollTop;
  expect(start).toBeGreaterThan(100);

  (button("Move Role 8 up").element() as HTMLElement).click();
  await expect.element(button("Save order")).toBeEnabled();
  await expect
    .poll(() => document.activeElement?.getAttribute("aria-label"))
    .toBe("Reorder Role 8");
  // A page move would start on the next frame and, with smooth motion, take several.
  for (let frame = 0; frame < 20; frame++)
    await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(scroller().scrollTop).toBeCloseTo(start, 0);
});

it("reveals the invalid field and summarizes the problem from Save entry", async () => {
  const controller = await controllerOwner();
  await withEntries(controller);
  const entry = controller
    .getSnapshot()
    .head!.document.sections.find((item) => item.kind === "experience")!
    .entries[0];
  await open(controller, `entry/${entry.id}`);
  await expect.element(button("Move Role 2 up")).toBeInTheDocument();
  (button("Move Role 2 up").element() as HTMLElement).click();
  const start = page.getByRole("textbox", {
    name: "Start date Year",
    exact: true,
  });
  await start.fill("20");
  await page
    .getByRole("textbox", { name: "End date Year", exact: true })
    .fill("20");
  await expect.element(button("Save entry")).toBeEnabled();
  scroller().scrollTop = scroller().scrollHeight;

  (button("Save entry").element() as HTMLElement).click();
  await expect.element(start).toHaveFocus();
  await expect
    .poll(
      () => footerOf("Save entry").querySelector('[role="alert"]')?.textContent,
    )
    .toBe("Use a valid YYYY, YYYY-MM, or YYYY-MM-DD date.");
});

it("reveals a distant invalid field from Save without moving the app around the form", async () => {
  const controller = await controllerOwner();
  await open(controller, `resume-layout/${await withResume(controller)}`);
  const margin = page.getByRole("textbox", {
    name: "Left margin (mm)",
    exact: true,
  });
  await margin.fill("bad");
  await expect.element(button("Save")).toBeEnabled();
  scroller().scrollTop = scroller().scrollHeight;
  expect(rect(margin.element()).bottom).toBeLessThan(rect(scroller()).top);

  (button("Save").element() as HTMLElement).click();
  await expect.element(margin).toHaveFocus();
  await expect
    .poll(() => rect(margin.element()).top)
    .toBeGreaterThanOrEqual(rect(scroller()).top);
  expect(rect(margin.element()).bottom).toBeLessThanOrEqual(
    rect(footerOf("Save")).top,
  );
  for (
    let element = scroller().parentElement;
    element;
    element = element.parentElement
  )
    expect(element.scrollTop).toBe(0);
});

it("explains a failed Save once, beside the visible actions", async () => {
  const controller = await controllerOwner();
  await open(controller, "profile", 844, 390);
  await page
    .getByRole("textbox", { name: "Full name", exact: true })
    .fill("Ana Silva");
  vi.spyOn(CareerStorage.prototype, "commit").mockRejectedValue(
    new DOMException("Disk full", "QuotaExceededError"),
  );
  scroller().scrollTop = 0;
  await button("Save").click();

  const error = page.getByRole("alert").filter({ hasText: "Disk full" });
  await expect.element(error).toBeVisible();
  expect(error.elements()).toHaveLength(1);
  expect(footerOf("Save").contains(error.element())).toBe(true);
  scroller().scrollTop = 0;
  expect(gapBelow("Save")).toBeCloseTo(0, 0);
  await expect.element(button("Save in this tab only")).toBeVisible();
});

it("keeps the text caret above the actions while writing", async () => {
  const controller = await controllerOwner();
  await open(controller, "summary", 500);
  const summary = page.getByRole("textbox", { name: "Summary", exact: true });
  await summary.click();
  for (let line = 0; line < 14; line++) await userEvent.keyboard("Line{Enter}");
  await userEvent.keyboard("Last");
  await expect.element(summary).toHaveTextContent(/Last$/);

  const range = window.getSelection()!.getRangeAt(0);
  expect(rect(summary.element()).height).toBeGreaterThan(250);
  expect(range.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    rect(footerOf("Save")).top,
  );
});
