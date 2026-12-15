import { describe, expect, it } from "vitest";

import {
  devicePreferencesSchema,
  readDevicePreferences,
  writeDevicePreferences,
} from "@/lib/career/device-preferences";
import {
  applyScope,
  createCareerDocument,
  readScope,
} from "@/lib/career/model";
import { destinationExists, parseDestination } from "@/lib/career/navigation";
import { createResume } from "@/lib/career/resumes";
import { devicePreferenceDefaults } from "@/types-and-constants/settings";

describe("validated workspace and Settings destinations", () => {
  it.each([
    ["backups", "settings/data"],
    ["languages", "settings/languages"],
    ["defaults", "settings/defaults"],
    ["settings", "settings/account"],
    ["selection/application", "resume-content/application"],
    ["settings/editing-preview", "settings/account"],
    ["library", "library"],
    ["preset/compact", "preset/compact"],
    ["starter/empty", "starter/empty"],
    ["new-entry/section/entry", "new-entry/section/entry"],
    ["settings/account", "settings/account"],
    ["settings/billing", "unavailable"],
    ["resume-layout/private name", "unavailable"],
    ["entry/a/b", "unavailable"],
    ["settings/data/extra", "unavailable"],
    ["https://example.com", "unavailable"],
    ["resume/", "unavailable"],
    ["entry/a\n", "unavailable"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(parseDestination(input)).toBe(expected);
  });

  it("rejects non-text history metadata without exposing or interpreting its contents", () => {
    for (const value of [null, {}, 7])
      expect(parseDestination(value)).toBe("unavailable");
  });

  it("requires resources or explicit creation drafts without seeding nullable records", () => {
    const document = createCareerDocument();
    document.resumes = [
      { ...createResume(document, "en-US"), id: "application" },
    ];
    expect(destinationExists(document, "resume-overview/application")).toBe(
      true,
    );
    expect(destinationExists(document, "resume-content/missing")).toBe(false);
    expect(destinationExists(document, "preset/missing")).toBe(false);
    expect(destinationExists(document, "starter/missing")).toBe(false);
    expect(destinationExists(document, "new-section/new")).toBe(false);
    expect(
      destinationExists(document, "new-section/new", "new-section/new"),
    ).toBe(true);
    expect(destinationExists(document, "settings/data")).toBe(true);
    expect(
      destinationExists(
        document,
        "resume-content/missing",
        "selection/missing",
      ),
    ).toBe(true);
    expect(destinationExists(document, "unavailable")).toBe(false);
  });
});

describe("browser preference boundaries", () => {
  it("uses independent defaults for missing, malformed, and unknown-version records", () => {
    for (const input of [
      undefined,
      null,
      { version: 2, values: { automaticRefresh: true } },
      {
        version: 1,
        values: { automaticRefresh: "yes" },
      },
    ]) {
      const result = readDevicePreferences(input);
      expect(result).toEqual({ livePreview: true });
      expect(result).not.toBe(devicePreferenceDefaults);
    }
  });

  it("reads Live preview from the version-1 refresh key without taking operational overrides", () => {
    const values = {
      initializationTimeoutMs: 100,
      compilationTimeoutMs: 600000,
      completedOperationDays: 0,
      completedOperationCount: 0,
    };
    expect(readDevicePreferences({ version: 1, values })).toEqual({
      livePreview: true,
    });
    expect(
      readDevicePreferences({
        version: 1,
        values: { ...values, automaticRefresh: false },
      }),
    ).toEqual({ livePreview: false });
    expect(
      readDevicePreferences({
        version: 1,
        values: { ...values, automaticRefresh: true },
      }),
    ).toEqual({ livePreview: true });
  });

  it("writes a version-1 record readable by builds that require the legacy numeric fields", () => {
    expect(writeDevicePreferences({ livePreview: false })).toEqual({
      version: 1,
      values: {
        initializationTimeoutMs: 120_000,
        compilationTimeoutMs: 30_000,
        completedOperationDays: 30,
        completedOperationCount: 1000,
        automaticRefresh: false,
      },
    });
  });

  it("rejects direct changes to removed settings or invalid toggle values", () => {
    expect(
      devicePreferencesSchema.safeParse({
        livePreview: true,
        compilationTimeoutMs: 100,
      }).success,
    ).toBe(false);
    expect(devicePreferencesSchema.safeParse({ livePreview: 1 }).success).toBe(
      false,
    );
  });
});

describe("workspace Resume defaults", () => {
  it("changes only the defaults scope and preserves existing frozen resume layouts", () => {
    const document = createCareerDocument();
    const original = createResume(document, "en-US");
    document.resumes = [original];
    const changed = applyScope(document, "defaults", {
      ...document.defaults,
      paper: "letter",
      fontSize: 12,
    });
    expect(changed.defaults.paper).toBe("letter");
    expect(changed.defaults.fontSize).toBe(12);
    expect(changed.resumes[0].layout).toEqual(original.layout);
    expect(document.defaults.paper).toBe("a4");
    const next = createResume(changed, "en-US");
    expect(next.layout.paper).toBe("letter");
    expect(next.layout.defaults?.fontSize).toBe(12);
    expect(readScope(changed, "defaults")).toEqual(changed.defaults);
    expect(applyScope(changed, "defaults", document.defaults).defaults).toEqual(
      document.defaults,
    );
  });

  it("rejects malformed and recursive defaults without changing committed values", () => {
    const document = createCareerDocument();
    expect(() =>
      applyScope(document, "defaults", { ...document.defaults, fontSize: -1 }),
    ).toThrow();
    expect(() =>
      applyScope(document, "defaults", {
        ...document.defaults,
        defaults: document.defaults,
      }),
    ).toThrow();
    expect(document.defaults.fontSize).toBe(10);
  });
});
