import { expect, test } from "@playwright/test";

import {
  revision,
  setupAccountTests,
  signIn,
  status,
} from "@/tests/support/e2e/accounts";

setupAccountTests();

test("recovers an account Delete whose response was lost, then registers Undo on reload", async ({
  page,
}) => {
  const { userId } = await signIn(page.context());
  await page.goto("/app");
  await expect(status(page, /^Saved to account · revision 0$/)).toBeVisible();
  const navigation = page.getByRole("navigation", {
    name: "Workspace navigation",
  });
  await navigation
    .getByRole("button", { name: "Experience", exact: true })
    .click();
  await page.getByRole("button", { name: "Section actions" }).click();
  await page.getByRole("menuitem", { name: "Delete section…" }).click();
  const review = page.getByRole("alertdialog");
  await expect(review.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.route(
    "**/api/account/workspace/operations",
    async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await review
    .getByRole("button", { name: "Delete section", exact: true })
    .click();
  await expect(
    review.getByRole("button", { name: "Check status" }),
  ).toBeEnabled();
  expect(await revision(userId)).toBe(1);
  await page.reload();
  await expect(page).toHaveURL(/\/app$/);
  await expect(
    navigation.getByRole("button", { name: "Experience", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /^Undo$/ }).click();
  await expect(
    navigation.getByRole("button", { name: "Experience", exact: true }),
  ).toBeVisible();
  expect(await revision(userId)).toBe(2);
});

test("explicit retry sends PATCH with the original operation ID and body", async ({
  page,
}) => {
  const { userId } = await signIn(page.context());
  await page.goto("/app");
  await expect(status(page, /^Saved to account · revision 0$/)).toBeVisible();
  const navigation = page.getByRole("navigation", {
    name: "Workspace navigation",
  });
  await navigation
    .getByRole("button", { name: "Actions for Experience" })
    .click();
  await page.getByRole("menuitem", { name: "Delete section…" }).click();
  let original: string | null = null;
  await page.route(
    "**/api/account/workspace/operations",
    async (route) => {
      expect(route.request().method()).toBe("POST");
      original = route.request().postData();
      await route.abort("failed");
    },
    { times: 1 },
  );
  const review = page.getByRole("alertdialog");
  await review
    .getByRole("button", { name: "Delete section", exact: true })
    .click();
  await expect(
    review.getByRole("button", { name: "Retry deletion" }),
  ).toBeEnabled();
  expect(await revision(userId)).toBe(0);
  const retry = page.waitForRequest(
    (request) =>
      request.url().endsWith("/workspace/operations") &&
      request.method() === "PATCH",
  );
  await review.getByRole("button", { name: "Retry deletion" }).click();
  expect((await retry).postData()).toBe(original);
  await expect(review).toBeHidden();
  await expect(
    navigation.getByRole("button", { name: "Experience", exact: true }),
  ).toHaveCount(0);
  expect(await revision(userId)).toBe(1);
});
