import { describe, expect, it } from "vitest";

import { recoveryFileKind } from "@/lib/career/recovery-export";
import { acceptsFile, checkFiles, rejectsDrag } from "@/lib/file-selection";

const accept = ".json,application/json";
const file = (name: string, type = "", size = 1) => ({ name, type, size });

describe("file selection", () => {
  it("accepts a matching extension or MIME type", () => {
    expect(acceptsFile(file("BACKUP.JSON"), accept)).toBe(true);
    expect(acceptsFile(file("backup", "application/json"), accept)).toBe(true);
    expect(acceptsFile(file("photo.png", "image/png"), "image/*")).toBe(true);
    expect(acceptsFile(file("backup.json.txt", "text/plain"), accept)).toBe(
      false,
    );
    expect(acceptsFile(file("anything"))).toBe(true);
  });

  it("keeps valid files and explains each rejected one", () => {
    const exact = file("exact.json", "", 2048);
    expect(
      checkFiles([exact, file("over.json", "", 2049), file("notes.txt")], {
        accept,
        maxBytes: 2048,
      }),
    ).toEqual({
      accepted: [exact],
      errors: [
        "“over.json” is larger than 2 KiB.",
        "“notes.txt” is not a supported file type.",
      ],
    });
  });

  it("rejects the whole selection when there are too many files", () => {
    const files = [file("a.json"), file("b.json")];
    expect(checkFiles(files, { accept, maxFiles: 1 }).accepted).toEqual([]);
    expect(checkFiles(files, { accept, maxFiles: 2 }).accepted).toEqual(files);
  });

  it("rejects a drag only when that is certain", () => {
    expect(rejectsDrag([{ type: "image/png" }], { accept })).toBe(true);
    expect(rejectsDrag([{ type: "" }], { accept })).toBe(false);
    expect(rejectsDrag([{ type: "text/x-custom" }], { accept: ".json" })).toBe(
      false,
    );
    expect(rejectsDrag([{ type: "" }, { type: "" }], { maxFiles: 1 })).toBe(
      true,
    );
  });
});

it("recognizes recovery inventories and raw chunks from their first bytes", async () => {
  const kind = (format: string) =>
    recoveryFileKind(new Blob([JSON.stringify({ format })]) as File);
  expect(await kind("verso.recovery.manifest")).toBe("manifest");
  expect(await kind("verso.recovery.raw")).toBe("raw");
  expect(await kind("verso.recovery")).toBe("drafts");
});
