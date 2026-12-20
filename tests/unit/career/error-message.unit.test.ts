import { expect, it } from "vitest";
import { z } from "zod";

import { errorMessage } from "@/lib/error-message";

it("lists each validation message once, without serialized issues", () => {
  const date = z.string().regex(/^\d{4}$/, "Use a valid date.");
  const result = z
    .object({
      start: date,
      end: date,
      name: z.string().min(1, "Enter a name."),
    })
    .safeParse({ start: "x", end: "y", name: "" });
  expect(errorMessage(result.error)).toBe("Use a valid date.\nEnter a name.");
});

it("keeps ordinary messages and falls back to text for anything without one", () => {
  expect(
    errorMessage(new DOMException("Disk full", "QuotaExceededError")),
  ).toBe("Disk full");
  expect(errorMessage(new DOMException("", "AbortError"))).toBe("AbortError");
  expect(errorMessage("offline")).toBe("offline");
});
