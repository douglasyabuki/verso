import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { TechnicalDetails } from "@/components/shared/technical-details";

it("keeps the compiler log closed until it is asked for", async () => {
  await render(
    <TechnicalDetails log="! Undefined control sequence.">
      <p>Compilation failed</p>
    </TechnicalDetails>,
  );
  const trigger = page.getByRole("button", { name: "Technical details" });
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(page.getByText("! Undefined control sequence."))
    .not.toBeInTheDocument();
  await trigger.click();
  await expect.element(page.getByText("Compilation failed")).toBeVisible();
  await expect
    .element(page.getByText("! Undefined control sequence."))
    .toBeVisible();
});
