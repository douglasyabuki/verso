import { describe, expect, it } from "vitest";

import {
  createCareerDocument,
  parsePortable,
  UnsupportedWorkspaceError,
  validateDocument,
} from "@/lib/career/model";
import {
  hanForm,
  pageDirection,
  uppercaseOutput,
} from "@/lib/career/output-text";
import {
  packsFor,
  scriptGraphemes,
} from "@/tools/compiler-proof/renderer/repertoire.mjs";

describe("pinned output text", () => {
  it("uppercases with full mappings and language rules", () => {
    expect(uppercaseOutput("straße", "de-DE")).toBe("STRASSE");
    expect(uppercaseOutput("istanbul", "tr-TR")).toBe("İSTANBUL");
    expect(uppercaseOutput("istanbul", "en-US")).toBe("ISTANBUL");
    expect(uppercaseOutput("опыт работы", "ru-RU")).toBe("ОПЫТ РАБОТЫ");
    expect(uppercaseOutput("الخبرة", "ar-SA")).toBe("الخبرة");
  });

  it("derives page direction and Han forms from the stored tag", () => {
    expect(pageDirection("ar-SA")).toBe("rtl");
    expect(pageDirection("az-Arab")).toBe("rtl");
    expect(pageDirection("ar-Latn")).toBe("ltr");
    expect(pageDirection("x-team")).toBe("ltr");
    expect(pageDirection("pa-PK")).toBe("rtl");
    expect(pageDirection("pa-IN")).toBe("ltr");
    expect(hanForm("zh-CN")).toBe("sc");
    expect(hanForm("zh-TW")).toBe("tc");
    expect(hanForm("zh-Hant-HK")).toBe("tc");
    expect(hanForm("ja-JP")).toBe("jp");
    expect(hanForm("ko-KR")).toBe("kr");
    expect(hanForm("en-US")).toBeNull();
    expect(hanForm("en-US", "tc")).toBe("tc");
  });

  it("resolves whole Han runs using the nearest kana or Hangul within each paragraph", () => {
    const forms = (text: string, fallback: "sc" | "tc" | null) =>
      scriptGraphemes(text, fallback, () => true)
        .filter(({ segment }) => /\p{Script=Han}/u.test(segment))
        .map(({ script }) => script);
    expect(forms("한 漢字 かな", "tc")).toEqual(["kr", "kr"]);
    expect(forms("한   漢字 かな", "tc")).toEqual(["jp", "jp"]);
    expect(forms("かな漢字\n漢字", "tc")).toEqual(["jp", "jp", "tc", "tc"]);
    expect(forms("漢字", null)).toEqual(["sc", "sc"]);
    expect(packsFor(["عربي", "かな漢字", "한국 漢字", "履歷"], "tc")).toEqual([
      "arabic",
      "jp",
      "kr",
      "tc",
    ]);
  });
});

describe("one supported content format", () => {
  it("rejects older workspaces and portable files without writing", () => {
    const document = createCareerDocument("en-US");
    const { template: _template, ...older } = document;
    expect(_template).toBe("yabuki-reference@2.0.0");
    expect(() => validateDocument(older)).toThrow(UnsupportedWorkspaceError);
    const envelope = {
      format: "verso.workspace",
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      workspaceId: "w",
      document,
    };
    expect(() => parsePortable(JSON.stringify(envelope), "workspace")).toThrow(
      /unsupported format/,
    );
    expect(() =>
      parsePortable(
        JSON.stringify({
          ...envelope,
          template: "yabuki-reference@1.0.3",
        }),
        "workspace",
      ),
    ).toThrow(/yabuki-reference@1.0.3/);
    const parsed = parsePortable(
      JSON.stringify({ ...envelope, template: "yabuki-reference@2.0.0" }),
      "workspace",
    );
    expect("document" in parsed && parsed.document).toEqual(document);
  });

  it("stores tags exactly and rejects case-insensitive duplicates", () => {
    const document = createCareerDocument("zh-hant-tw");
    expect(document.languages[0].tag).toBe("zh-hant-tw");
    document.languages.push({ tag: "ZH-Hant-TW", active: true });
    expect(() => validateDocument(document)).toThrow(/Duplicate language/);
  });
});
