import { describe, expect, it } from "vitest";

import {
  languageTagError,
  parseLanguageTag,
  sameLanguageTag,
} from "@/lib/career/language-tag";

describe("BCP 47 language tags", () => {
  it.each([
    ["en-US", { language: "en", script: "", region: "US" }],
    ["zh-Hant-TW", { language: "zh", script: "Hant", region: "TW" }],
    ["zh-hans-cn", { language: "zh", script: "Hans", region: "CN" }],
    ["es-419", { language: "es", script: "", region: "419" }],
    ["sl-rozaj-biske", { language: "sl", script: "", region: "" }],
    ["de-CH-1901", { language: "de", script: "", region: "CH" }],
    ["zh-yue-HK", { language: "zh", script: "", region: "HK" }],
    ["en-US-u-ca-gregory-x-internal", { language: "en", region: "US" }],
  ])("reads the subtags of %s", (tag, subtags) => {
    expect(parseLanguageTag(tag)).toMatchObject({
      tag,
      kind: "langtag",
      ...subtags,
    });
  });

  it("accepts private-use and grandfathered tags as stored", () => {
    expect(parseLanguageTag("x-team-glossary")).toMatchObject({
      tag: "x-team-glossary",
      kind: "privateuse",
      language: "",
    });
    expect(parseLanguageTag("i-Klingon")?.kind).toBe("grandfathered");
    expect(parseLanguageTag("zh-min-nan")?.kind).toBe("grandfathered");
  });

  it.each([
    "",
    "e",
    "en_US",
    "en--US",
    "en-",
    "x",
    "x-toolongvalue",
    "de-1901-1901",
    "en-a-bbb-a-ccc",
    "en-a",
    "en-x",
    " en",
    `${"a".repeat(8)}-${"x-abcdefgh-".repeat(10)}a`,
  ])("rejects %j", (tag) => {
    expect(parseLanguageTag(tag)).toBeNull();
  });

  it("limits tags to 100 characters", () => {
    const longest = `x-${Array.from({ length: 11 }, () => "abcdefgh").join("-")}`;
    expect(longest).toHaveLength(100);
    expect(parseLanguageTag(longest)?.tag).toBe(longest);
    const tag = `en-x-${"abcdefg-".repeat(12)}`
      .slice(0, 101)
      .replace(/-$/, "a");
    expect(tag.length).toBeGreaterThan(100);
    expect(parseLanguageTag(tag)).toBeNull();
    expect(languageTagError(tag)).toBe("Use at most 100 characters.");
  });

  it("rejects duplicates that differ only in case", () => {
    expect(sameLanguageTag("zh-hant-tw", "zh-Hant-TW")).toBe(true);
    expect(languageTagError("EN-us", ["en-US"])).toBe(
      "en-US is already added.",
    );
    expect(languageTagError("en-GB", ["en-US"])).toBeNull();
  });
});
