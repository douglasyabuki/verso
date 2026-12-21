import { expect, it } from "vitest";

import { fileSize } from "@/lib/file-size";

it("shows PDFs below one MiB in KiB instead of 0.0 MiB", () => {
  expect(fileSize(512)).toBe("512 B");
  expect(fileSize(25_572)).toBe("25 KiB");
  expect(fileSize(1024 * 1024 - 1)).toBe("1.0 MiB");
  expect(fileSize(1023 * 1024)).toBe("1023 KiB");
  expect(fileSize(50 * 1024 * 1024)).toBe("50.0 MiB");
});
