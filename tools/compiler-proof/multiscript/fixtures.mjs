/** Fictional multiscript fixtures, link cases, and their expected text. */
import { urlError } from "../../../lib/url-validation.ts";
import { lineBreakOffsets } from "../renderer/linebreak.mjs";

const metacharacters = "# $ & % _ { } [ ] ( ) ~ ^ \\ * @ < > `";
const links = [
  ["https://example.com/resume?a=1&b=%E6%97%A5#work", metacharacters],
  ["http://example.com/?name=A%20B&value=1#details", "Website"],
  ["mailto:editor@example.com?subject=CV%20review", "Email"],
  ["tel:+15550100", "Phone"],
];

/** Destinations every candidate must reject before rendering. */
export const rejectedLinks = [
  "https://",
  "https://invalid URL",
  "ftp://example.com",
  "javascript:alert(1)",
  "data:text/plain,x",
  "mailto:",
  "tel:",
];

for (const [url] of links) {
  const error = urlError(url);
  if (error) throw new Error(`Invalid proof link ${url}. ${error}`);
}
for (const url of rejectedLinks) {
  if (!urlError(url)) throw new Error(`Invalid link passed validation: ${url}`);
}

const ltr = (text, extra = {}) => ({ dir: "ltr", text, ...extra });
const rtl = (text, extra = {}) => ({ dir: "rtl", text, ...extra });
const linkBlocks = links.map(([url, text]) => ltr(text, { url }));
const stress = "ста́ж за́мок замо́к — Café Café Réalisations español";

const mixedArabic =
  "طَوَّرْتُ واجِهَةَ API لِفَرِيقِ Atlas في عام 2026، وقُدْتُ ثلاثة مهندسين (فريق المنصة) لإطلاق خدمة Verso في ١٢ دولة؛ ثم حسّنتُ الأداء بنسبة ٤٥٫٥٪ خلال الربع الأول.";
const mixedTargets = {
  word: "مهندسين",
  partial: ["وقُدْتُ", "ثلاثة"],
  cross: ["واجِهَةَ", "الأداء"],
};
const arabicDetails = [
  rtl("الخبرة المهنية", { weight: "heavy" }),
  rtl("صَحَفِيَّةٌ دَوْلِيَّةٌ (مُحَرِّرٌ) ١٢٣", { weight: "bold" }),
  rtl("لا لأ لإ لآ الإسلام والسلام والأعمال الآن"),
  rtl("مُدَرِّسٌ حَقًّا اللُّغَةُ مُحَمَّدٌ"),
  rtl("في ١٢٣٬٤٥٦٫٧٨ و٩٥٪ (٢٠٢٤–٢٠٢٦)؛ هل؟ «نعم»، 2026."),
];

const cjk = [
  [
    "zh-Hans-CN",
    "sc",
    "项目经历：我负责开发、测试和维护系统（Verso）。",
    "骨直边今令",
    ["负责", "开发", "系统"],
  ],
  [
    "zh-Hant-TW",
    "tc",
    "專案經歷：我負責開發、測試與維護系統（Verso）。",
    "骨直邊今令",
    ["負責", "開發", "系統"],
  ],
  [
    "ja-JP",
    "jp",
    "職務経歴：新しい仕組みを設計し、サービスの品質を改善しました。",
    "骨直辺今令",
    ["新しい", "仕組み", "品質"],
  ],
  [
    "ko-KR",
    "kr",
    "경력 사항: 漢字를 포함한 서비스 개발과 품질(品質) 개선을 담당했습니다. ",
    "骨直邊今令 한글",
    ["포함한", "漢字를", "개발과"],
  ],
];

/** One fixture suite for every candidate. A block is one paragraph in logical order. */
export const fixtures = [
  {
    id: "ar-resume",
    tag: "ar-SA",
    form: null,
    title: `CV ${metacharacters}`,
    author: `Author ${metacharacters} — صَحَفِيَّةٌ`,
    blocks: [
      ltr(`Heading ${metacharacters}`),
      ...arabicDetails,
      rtl(mixedArabic),
      ltr("Led the Atlas platform team from 2024 to 2026."),
      ltr("editor@example.com · +1 (555) 0100"),
      ...linkBlocks,
      ltr(stress),
    ],
  },
  {
    id: "ar-prose-in-ltr",
    tag: "en-US",
    form: null,
    title: "Arabic prose in an LTR resume",
    author: "Fictional Author",
    blocks: [
      ltr("Work experience", { weight: "heavy" }),
      rtl("أدرتُ فريقًا دوليًّا وأطلقتُ ثلاث خدمات عامة.", { align: "left" }),
      ltr("Edited الأخبار for مُحَمَّدٌ, then (لا) and ٢٠٢٦ too."),
      ltr("Plain Latin prose follows the Arabic."),
    ],
  },
  {
    id: "ar-wrap",
    tag: "ar-SA",
    form: null,
    title: "Wrapped mixed paragraphs",
    author: "Fictional Author",
    blocks: [
      ...[52, 75, 110, 150].map((width) =>
        rtl(mixedArabic, {
          width,
          ...(width === 110 ? { targets: mixedTargets } : {}),
        }),
      ),
      rtl(`${mixedArabic} `.repeat(6).trim(), { before: 98 }),
    ],
  },
  {
    id: "cyrillic-stress",
    tag: "ru-RU",
    form: null,
    title: "Ударение",
    author: "Автор",
    blocks: [
      ltr("Опыт работы", { weight: "heavy" }),
      ltr(stress),
      ltr("ста́ж за́мок", { weight: "bold" }),
      ltr("ста́ж за́мок", { italic: true }),
      ltr("Подготовила ста́ж для большо́го проекта и за́мок для архива.", {
        width: 62,
        targets: {
          word: "большо́го",
          partial: ["ста́ж", "для"],
          cross: ["ста́ж", "архива"],
        },
      }),
    ],
  },
  {
    id: "shared-glyphs",
    tag: "ar-SA",
    form: null,
    title: "Shared glyphs with distinct sources",
    author: "Fictional Author",
    blocks: [ltr("Δ ∆ Δ ∆ ’ ʼ ’ ʼ"), rtl("لَا لاَ لا لَا لاَ"), rtl("شَّ شَّ بِّ بِّ شَّ")],
  },
  ...cjk.map(([tag, form, wording, regional, [word, end, cross]]) => ({
    id: tag,
    tag,
    form,
    title: `CV ${metacharacters}`,
    author: `Author ${metacharacters} — ${wording.trim()}`,
    blocks: [
      ltr(`Heading ${metacharacters}`),
      ltr(wording.trim(), { weight: "heavy" }),
      ltr(wording.trim(), { weight: "bold" }),
      ltr(wording.repeat(8).trim()),
      ltr(wording.repeat(3).trim(), {
        width: 61,
        targets: {
          word,
          partial: tag === "ko-KR" ? [end, word] : [word, end],
          cross: [word, cross],
        },
      }),
      ltr(regional),
      ...linkBlocks,
      ltr(stress),
    ],
  })),
];

/** Text offsets (UTF-16) at which Unicode 17 UAX #14 allows a wrap. */
export function breakOffsets(text) {
  return new Set(lineBreakOffsets(text));
}

/** Split a block into maximal same-face runs without changing its logical text. */
export function faceRuns(block, form) {
  const face = (character) =>
    /[\p{Script=Arabic}،؛؟٪-٬]/u.test(character)
      ? "arabic"
      : form &&
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-￯]/u.test(
            character,
          )
        ? "cjk"
        : /[\p{L}\p{N}]/u.test(character)
          ? "latin"
          : null;
  const runs = [];
  for (const character of block.text) {
    const wanted =
      face(character) ??
      runs.at(-1)?.face ??
      (block.dir === "rtl" ? "arabic" : "latin");
    if (runs.at(-1)?.face === wanted) runs.at(-1).text += character;
    else runs.push({ face: wanted, text: character });
  }
  return runs;
}

/** Mark a selection specimen's target words without changing its layout inputs. */
export function targetColors(block) {
  if (!block.targets) return [];
  const { word, partial, cross } = block.targets;
  return [
    ["word", word, "FF0000"],
    ["partialStart", partial[0], "00B000"],
    ["partialEnd", partial[1], "0000FF"],
    ["crossStart", cross[0], "FF00FF"],
    ["crossEnd", cross[1], "00B0FF"],
  ];
}

/** The fixture's blocks joined by newlines, as a reader should copy them. */
export function expectedText(fixture) {
  return fixture.blocks.map(({ text }) => text).join("\n");
}

/** The fixture's link destinations, sorted. */
export function fixtureLinks(fixture) {
  return fixture.blocks.flatMap(({ url }) => (url ? [url] : [])).sort();
}
