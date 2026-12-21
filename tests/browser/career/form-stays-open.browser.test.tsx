import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { createResume } from "@/lib/career/resumes";
import type { CareerController } from "@/stores/career/controller";
import {
  controllerOwner,
  setupCareerTests,
} from "@/tests/support/browser/career";

setupCareerTests();

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });
const main = () => page.getByRole("main");

/** Wait for the last operation and its maintenance before the workspace unmounts. */
const settled = (controller: CareerController) =>
  expect.poll(() => controller.getSnapshot().saving).toBe(false);

/** Record whether another workspace view is ever mounted while a form settles. */
function watchOverview() {
  let seen = false;
  const observer = new MutationObserver(() => {
    seen ||= Boolean(document.querySelector('[data-list-id="profile"]'));
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    return seen;
  };
}

it.each([
  ["profile", "Full name"],
  ["summary", "Heading"],
  ["section", "Section internal name"],
  ["resume-details", "Resume name"],
])(
  "keeps the %s form open after Save, Undo, and Cancel",
  async (kind, label) => {
    const controller = await controllerOwner();
    const document_ = controller.getSnapshot().head!.document;
    const resume = { ...createResume(document_, "en-US"), name: "Application" };
    expect(await controller.command(`resume/${resume.id}`, resume)).toBe(true);
    const scope =
      kind === "section"
        ? `section/${document_.sections[0].id}`
        : kind === "resume-details"
          ? `resume-details/${resume.id}`
          : kind;
    await page.viewport(1280, 900);
    window.history.replaceState({}, "", `?scope=${scope}`);
    await render(<CareerWorkspace controller={controller} />);
    const field = main().getByRole("textbox", { name: label, exact: true });
    await expect.element(field).toBeVisible();
    const original = (field.element() as HTMLInputElement).value;
    const save = main().getByRole("button", { name: "Save", exact: true });
    const overviewSeen = watchOverview();
    const entries = window.history.length;

    await field.fill("Changed");
    await save.click();
    await expect.poll(() => controller.getSnapshot().undoCount).toBe(2);
    await expect.element(field).toHaveValue("Changed");
    await expect.element(save).toBeDisabled();
    await expect
      .poll(() =>
        document.activeElement?.hasAttribute("data-editing-form-heading"),
      )
      .toBe(true);

    // One invocation undoes the Save while its form stays open.
    await button("Undo").click();
    await expect.element(field).toHaveValue(original);
    expect(controller.getSnapshot().redoCount).toBe(1);
    await button("Redo").click();
    await expect.element(field).toHaveValue("Changed");

    await field.fill("Discard me");
    await main().getByRole("button", { name: "Cancel", exact: true }).click();
    await expect.element(field).toHaveValue("Changed");
    expect(controller.isDirty()).toBe(false);
    expect(window.location.pathname).toBe(`/app/${scope}`);
    expect(window.history.length).toBe(entries);
    expect(overviewSeen()).toBe(false);
    await settled(controller);
  },
);

it("undoes from the keyboard after Save without leaving the form", async () => {
  const controller = await controllerOwner();
  window.history.replaceState({}, "", "?scope=profile");
  await page.viewport(1280, 900);
  await render(<CareerWorkspace controller={controller} />);
  const field = main().getByRole("textbox", { name: "Full name", exact: true });
  await field.fill("Ana Silva");
  await main().getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() =>
      document.activeElement?.hasAttribute("data-editing-form-heading"),
    )
    .toBe(true);
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.element(field).toHaveValue("");
  await settled(controller);
});

it("keeps the scroll position when saving a long form", async () => {
  const controller = await controllerOwner();
  window.history.replaceState({}, "", "?scope=profile");
  await page.viewport(1280, 400);
  await render(<CareerWorkspace controller={controller} />);
  await main()
    .getByRole("textbox", { name: "Full name", exact: true })
    .fill("Ana Silva");
  const save = main().getByRole("button", { name: "Save", exact: true });
  save.element().scrollIntoView({ block: "center" });
  const scroller = document.querySelector("[data-workspace-scroll]")!;
  const start = scroller.scrollTop;
  expect(start).toBeGreaterThan(50);
  (save.element() as HTMLElement).click();
  await expect
    .poll(() =>
      document.activeElement?.hasAttribute("data-editing-form-heading"),
    )
    .toBe(true);
  expect(Math.abs(scroller.scrollTop - start)).toBeLessThan(2);
  await settled(controller);
});

it("returns to Career details and focuses its heading when the open section is archived", async () => {
  const controller = await controllerOwner();
  const section = controller.getSnapshot().head!.document.sections[0];
  window.history.replaceState({}, "", `?scope=section/${section.id}`);
  await page.viewport(1280, 900);
  await render(<CareerWorkspace controller={controller} />);
  await button("Section actions").click();
  await page.getByRole("menuitem", { name: "Archive section" }).click();
  await expect
    .poll(() => controller.getSnapshot().head!.document.sections[0].archived)
    .toBe(true);
  await expect
    .element(main().getByRole("heading", { name: /^Career details/ }))
    .toHaveFocus();
  await expect
    .element(main().getByRole("button", { name: "Open section" }))
    .toBeVisible();
  await settled(controller);
});
