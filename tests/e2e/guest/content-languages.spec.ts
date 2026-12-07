import { expect, test } from "@playwright/test";

test("adds catalog and custom content languages with the keyboard and saves or cancels", async ({
  page,
}) => {
  await page.goto("/app/settings/languages");
  const settings = page.getByRole("dialog", { name: "Settings" });
  const picker = settings.getByRole("combobox", {
    name: "Add content language",
  });
  const custom = settings.getByRole("textbox", { name: "Custom language tag" });
  const add = settings.getByRole("button", { name: "Add language" });
  const save = settings.getByRole("button", { name: "Save", exact: true });
  const deactivate = (tag: string) =>
    settings.getByRole("button", { name: `Deactivate ${tag}`, exact: true });
  const reactivate = (tag: string) =>
    settings.getByRole("button", { name: `Reactivate ${tag}`, exact: true });

  async function search(query: string) {
    await picker.focus();
    await picker.press("ControlOrMeta+a");
    await picker.pressSequentially(query);
  }

  async function selectCustom(query: string) {
    await search(query);
    await expect(page.getByRole("option")).toHaveText(["Custom language tag…"]);
    await picker.press("ArrowDown");
    await picker.press("Enter");
    await expect(custom).toBeFocused();
  }

  await picker.focus();
  await picker.press("ArrowDown");
  const options = page.getByRole("option");
  // The default workspace already has en-US. The custom row is last.
  await expect(options).toHaveCount(766 + 9 - 1 + 1);
  const featured = [
    "pt-BR",
    "es-ES",
    "fr-FR",
    "ru-RU",
    "ar-SA",
    "zh-Hans-CN",
    "zh-Hant-TW",
    "ja-JP",
    "ko-KR",
  ];
  for (const [index, tag] of featured.entries()) {
    await expect(
      options.nth(index).getByText(tag, { exact: true }),
    ).toBeVisible();
  }
  await picker.press("Escape");
  await search("German (Switzerland)");
  await expect(
    page.getByRole("option", { name: /German \(Switzerland\).*de-CH/ }),
  ).toBeVisible();
  await search("de-CH");
  await expect(page.getByRole("option")).toHaveCount(2);
  await picker.press("ArrowDown");
  await picker.press("Enter");
  await expect(picker).toHaveValue("de-CH");
  await expect(deactivate("de-CH")).toHaveCount(0);
  await add.focus();
  await add.press("Enter");
  await deactivate("de-CH").click();

  await selectCustom("DE-ch");
  await custom.fill("DE-ch");
  await add.click();
  await expect(settings.getByText("de-CH is already added.")).toBeVisible();
  await reactivate("de-CH").click();
  await custom.fill("x-Verso-Demo");
  await add.click();

  await selectCustom("i-klingon");
  await custom.fill("i-Klingon");
  await add.click();
  await deactivate("i-Klingon").click();
  await save.click();
  await expect(settings.getByRole("status")).toHaveText("No unsaved changes");
  await page.reload();
  await expect(deactivate("de-CH")).toBeVisible();
  await expect(deactivate("x-Verso-Demo")).toBeVisible();
  await expect(reactivate("i-Klingon")).toBeVisible();

  await selectCustom("x-cancelled");
  await custom.fill("x-cancelled");
  await add.click();
  await expect(settings.getByRole("alert")).toContainText(
    "Use a BCP 47 language tag",
  );
  await custom.fill("x-cancel");
  await add.click();
  await expect(deactivate("x-cancel")).toBeVisible();
  await deactivate("de-CH").click();
  await settings.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(deactivate("x-cancel")).toHaveCount(0);
  await expect(deactivate("de-CH")).toBeVisible();
  await expect(reactivate("i-Klingon")).toBeVisible();
});
