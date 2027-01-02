import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { createEntry } from "@/lib/career/model";
import {
  controllerOwner,
  setupCareerTests,
} from "@/tests/support/browser/career";

setupCareerTests();
afterEach(() => vi.restoreAllMocks());

const scroller = () =>
  document.querySelector<HTMLElement>("[data-workspace-scroll]")!;
const form = () => page.getByRole("region", { name: "Editing form" });
const formOffset = () =>
  form().element().getBoundingClientRect().top -
  scroller().getBoundingClientRect().top;

/** Open a section, or its last entry, with enough entries to push the form below the list. */
async function openList(destination: "list" | "entry" = "list") {
  const controller = await controllerOwner();
  const section = controller
    .getSnapshot()
    .head!.document.sections.find((item) => item.kind === "experience")!;
  let id = section.id;
  for (let index = 1; index <= 12; index++) {
    const entry = createEntry("experience");
    entry.name = `Role ${index}`;
    expect(
      await controller.command(`new-entry/${section.id}/${entry.id}`, entry),
    ).toBe(true);
    if (destination === "entry") id = entry.id;
  }
  await page.viewport(1440, 900);
  window.history.replaceState({}, "", `?scope=${destination}/${id}`);
  await render(<CareerWorkspace controller={controller} />);
  await expect.element(edit("Role 1")).toBeInTheDocument();
}

const edit = (name: string) =>
  page.getByRole("button", { name: `Edit ${name}`, exact: true });

/** Click without the pointer setup that scrolls the target into view first. */
const open = (name: string) => (edit(name).element() as HTMLElement).click();

/** Record the position of each painted frame until the returned stop runs. */
function trackFrames() {
  const positions = [scroller().scrollTop];
  const { port1, port2 } = new MessageChannel();
  let frame = 0;
  const next = () => {
    frame = requestAnimationFrame(() => port2.postMessage(null));
  };
  port1.onmessage = () => {
    positions.push(scroller().scrollTop);
    next();
  };
  next();
  return () => {
    cancelAnimationFrame(frame);
    port1.close();
    return positions;
  };
}

const ascending = (positions: number[]) =>
  positions.every((top, index) => !index || top >= positions[index - 1]);

it("scrolls smoothly from the list to the selected entry's form", async () => {
  await openList();
  const scrollTo = vi.spyOn(scroller(), "scrollTo");
  const stopFirst = trackFrames();
  open("Role 1");
  await expect.poll(formOffset).toBeCloseTo(16, -0.5);
  const first = stopFirst();
  // Check the requested motion and arrival: a busy machine can drop the frames between.
  const smooth = scrollTo.mock.calls
    .map(([options]) => options as unknown as ScrollToOptions)
    .find(({ behavior }) => behavior === "smooth");
  expect(smooth?.top).toBeGreaterThan(first[0]);
  expect(Math.abs(smooth!.top! - scroller().scrollTop)).toBeLessThan(2);
  expect(ascending(first)).toBe(true);
  expect(form().element().contains(document.activeElement)).toBe(true);

  // Choosing another entry starts where the reader is, not at the top.
  edit("Role 12").element().scrollIntoView({ block: "center" });
  const start = scroller().scrollTop;
  expect(start).toBeGreaterThan(100);
  const stopNext = trackFrames();
  open("Role 12");
  await expect
    .element(form().getByRole("textbox", { name: "Internal name" }))
    .toHaveValue("Role 12");
  await expect.poll(formOffset).toBeCloseTo(16, -0.5);
  expect(ascending(stopNext())).toBe(true);

  // Choosing the entry being edited returns to its form.
  scroller().scrollTop = start;
  open("Role 12");
  await expect.poll(formOffset).toBeCloseTo(16, -0.5);
});

it("moves to the form at once under reduced motion", async () => {
  await openList();
  const matchMedia = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation((query) =>
    matchMedia(query.includes("prefers-reduced-motion") ? "all" : query),
  );
  const stop = trackFrames();
  open("Role 1");
  await expect.poll(formOffset).toBeCloseTo(16, -0.5);
  expect([...new Set(stop())]).toEqual([0, scroller().scrollTop]);
});

it("scrolls to the form when an entry URL is opened directly", async () => {
  await openList("entry");
  await expect.poll(formOffset).toBeCloseTo(16, -0.5);
  expect(scroller().scrollTop).toBeGreaterThan(100);
  expect(form().element().contains(document.activeElement)).toBe(true);
});

it("returns to the list position with Back", async () => {
  await openList();
  edit("Role 12").element().scrollIntoView({ block: "center" });
  const start = scroller().scrollTop;
  open("Role 12");
  await expect.poll(formOffset).toBeCloseTo(16, -0.5);
  window.history.back();
  await expect.element(form()).not.toBeInTheDocument();
  await expect.poll(() => scroller().scrollTop).toBe(start);
});
