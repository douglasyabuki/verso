import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { PublicLink } from "@/components/career/copy-link";

const path = `/pdf/v/${"W".repeat(43)}`;
const url = new URL(path, window.location.origin).href;

afterEach(() => vi.restoreAllMocks());

it("copies a public link without moving the button or rewrapping the URL", async () => {
  await render(
    <div style={{ width: 360 }}>
      <PublicLink path={path} />
    </div>,
  );
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const link = page.getByRole("link", { name: url });
  await expect.element(link).toHaveAttribute("href", path);
  const copy = page.getByRole("button", { name: "Copy link", exact: true });
  const box = (element: Element) => element.getBoundingClientRect().toJSON();
  const before = [box(link.element()), box(copy.element())];
  await copy.click();
  const copied = page.getByRole("button", { name: "Copied", exact: true });
  await expect.element(copied).toBeVisible();
  expect(write).toHaveBeenCalledWith(url);
  await expect.element(page.getByRole("status")).toHaveTextContent("Copied");
  expect([box(link.element()), box(copied.element())]).toEqual(before);

  await expect.element(copy).toBeVisible();
  write.mockRejectedValueOnce(new Error("Denied"));
  await copy.click();
  await expect
    .element(page.getByRole("status"))
    .toHaveTextContent("Copy the link manually");
});
