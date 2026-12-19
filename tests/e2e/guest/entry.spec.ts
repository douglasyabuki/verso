import { expect, type Page, test } from "@playwright/test";

import { installHarness } from "@/tests/support/e2e/career-harness";

const welcomeHeading = (page: Page) =>
  page.getByRole("heading", {
    level: 1,
    name: "One career record. Every tailored resume.",
  });

test("the welcome page stays visible with guest data, and Continue as guest opens the workspace", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: /Career details.*Overview/ }),
  ).toBeVisible();

  await page.goto("/");
  await expect(welcomeHeading(page)).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Continue as guest" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("heading", { name: /Career details.*Overview/ }),
  ).toBeVisible();
});

test("workspace deep links survive reload and legacy links redirect to paths", async ({
  page,
}) => {
  await page.goto("/app/settings/data");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();
  await page.reload();
  await expect(settings).toBeVisible();
  await expect(page).toHaveURL(/\/app\/settings\/data$/);

  await page.goto("/?scope=settings%2Faccount");
  await expect(page).toHaveURL(/\/app\/settings\/account$/);
  await expect(settings).toBeVisible();
});

test("an entry deep link scrolls to its form on load and reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: /Career details.*Overview/ }),
  ).toBeVisible();
  await installHarness(page);
  const id = await page.evaluate(async () => {
    const { CareerController, createEntry } = window.careerHarness;
    const controller = new CareerController();
    await controller.initialize();
    const section = controller
      .getSnapshot()
      .head!.document.sections.find(({ kind }) => kind === "experience")!;
    const entry = createEntry("experience");
    await controller.command(`new-entry/${section.id}/${entry.id}`, entry);
    await controller.dispose();
    return entry.id;
  });
  const offset = () =>
    page.getByRole("region", { name: "Editing form" }).evaluate((form) => {
      const scroller = form.closest("[data-workspace-scroll]")!;
      return (
        form.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      );
    });
  await page.goto(`/app/entry/${id}`);
  await expect.poll(offset).toBeCloseTo(16, -0.5);
  await page.reload();
  await expect.poll(offset).toBeCloseTo(16, -0.5);
});

test("a session cookie routes / to the workspace without rendering the welcome page", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([
      { name: "better-auth.session_token", value: "stale", url: baseURL! },
    ]);
  const response = await page.request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toMatch(/\/app$/);
});
