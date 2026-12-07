/** Fictional typed resumes for the full renderer contract. */

/** The plain and emphasized specimens both use this run of Han characters. */
export function hanSpecimenBlocks() {
  const characters = Array.from({ length: 20_900 }, (_, index) =>
    String.fromCodePoint(0x4e00 + index),
  );
  const blocks = [];
  for (let at = 0; at < characters.length; at += 2600)
    blocks.push(characters.slice(at, at + 2600).join(""));
  return blocks;
}

export const baseSettings = {
  headingColor: "template-default",
  bodyColor: "template-default",
  pageSize: "a4",
  fontSize: 11,
  marginTop: 18,
  marginBottom: 25.4,
  marginLeft: 25,
  marginRight: 20,
  lineHeight: 1.2,
  sectionGap: 4,
  targetPages: 3,
  fontFamily: "inter",
  nameSize: "template-default",
  nameWeight: "regular",
  headerAlignment: "center",
  nameContactGap: "template-default",
  headerGap: "template-default",
  contactIcons: "on",
  sectionSize: "template-default",
  sectionWeight: "black",
  sectionCasing: "original",
  sectionBelow: "template-default",
  sectionDivider: "on",
  dividerThickness: "template-default",
  entryTitleSize: "template-default",
  entryTitleWeight: "bold",
  entrySubtitleSize: "template-default",
  entrySubtitleWeight: "bold",
  headingSubtitleGap: "template-default",
  beforeDetailsGap: "template-default",
  entryGap: "template-default",
  paragraphGap: "template-default",
  bulletMarker: "disc",
  bulletIndent: "template-default",
  bulletTextGap: "template-default",
  bulletGap: "template-default",
  listAbove: "template-default",
  listBelow: "template-default",
  secondaryColor: "template-default",
  linkColor: "template-default",
  iconColor: "template-default",
  dividerColor: "template-default",
  pageNumbering: "hidden",
  pageNumberAlignment: "center",
  pageNumberFormat: "page-x",
};

const metacharacters = "# $ & % _ { } [ ] ( ) ~ ^ \\ * @ < > `";

const wording = {
  "en-US": {
    direction: "ltr",
    form: null,
    name: "Alex Example",
    place: "Example City",
    labels: { page: "Page", of: "of" },
    summaryHeading: "Summary",
    summary:
      "Platform lead with ten years of experience in accessible publishing tools, data pipelines, and international teams.",
    headings: ["Work experience", "Education", `Skills ${metacharacters}`],
    title: "Senior platform engineer",
    subtitle: "Example Publishing Company",
    details: ["Jan 2020", "Dec 2026", "Example City"],
    bullets: [
      "Led the migration of a publishing platform used by thousands of editors.",
      [
        { text: "Reduced build times by ", emphasis: false, href: "" },
        { text: "forty percent", emphasis: true, href: "" },
        {
          text: " and documented the results in a ",
          emphasis: false,
          href: "",
        },
        {
          text: "public report",
          emphasis: false,
          href: "https://example.com/report?a=1&b=%E6%97%A5#work",
        },
        { text: ".", emphasis: false, href: "" },
      ],
      `Handled literal input such as ${metacharacters} without changing it.`,
    ],
    link: "Project website",
  },
  "ru-RU": {
    direction: "ltr",
    form: null,
    name: "Алекс Пример",
    place: "Примерный город",
    labels: { page: "Страница", of: "из" },
    summaryHeading: "О себе",
    summary:
      "Руководитель платформы с десятилетним стажем: доступные издательские инструменты и международные команды.",
    headings: ["Опыт работы", "Образование", "Навыки"],
    title: "Ведущий инженер",
    subtitle: "Издательство «Пример»",
    details: ["янв. 2020", "дек. 2026", "Примерный город"],
    bullets: [
      "Руководила переносом издательской платформы, которой пользуются тысячи редакторов.",
      [
        { text: "Сократила время сборки на ", emphasis: false, href: "" },
        { text: "сорок процентов", emphasis: true, href: "" },
        { text: " за один квартал.", emphasis: false, href: "" },
      ],
      "Подготовила ста́ж для большо́го проекта и за́мок для архива.",
    ],
    link: "Сайт проекта",
  },
  "ar-SA": {
    direction: "rtl",
    form: null,
    numbering: "arabic",
    name: "ألكس مثال",
    place: "مدينة المثال",
    labels: { page: "صفحة", of: "من" },
    summaryHeading: "الملخص",
    summary:
      "قائد منصة بخبرة ١٠ سنوات في أدوات النشر (API) وفرق Atlas الدولية، حَقَّقْتُ نتائج واضحة.",
    headings: ["الخبرة المهنية", "التعليم", "المهارات"],
    title: "مهندس منصة أول",
    subtitle: "شركة المثال للنشر",
    details: ["يناير ٢٠٢٠", "ديسمبر ٢٠٢٦", "مدينة المثال"],
    bullets: [
      "قُدْتُ نقل منصة نشر يستخدمها آلاف المحررين في ١٢ دولة.",
      [
        { text: "خفّضتُ زمن البناء بنسبة ", emphasis: false, href: "" },
        { text: "أربعين بالمئة", emphasis: true, href: "" },
        { text: " ونشرتُ ", emphasis: false, href: "" },
        {
          text: "تقريرًا عامًّا",
          emphasis: false,
          href: "https://example.com/report?a=1&b=%E6%97%A5#work",
        },
        { text: ".", emphasis: false, href: "" },
      ],
      "طَوَّرْتُ واجِهَةَ API لِفَرِيقِ Atlas في عام 2026، ثم حسّنتُ الأداء بنسبة ٤٥٫٥٪ خلال الربع الأول.",
    ],
    link: "موقع المشروع",
  },
  "zh-Hans-CN": {
    direction: "ltr",
    form: "sc",
    name: "示例姓名",
    place: "示例市",
    labels: { page: "第", of: "/" },
    summaryHeading: "个人简介",
    summary:
      "拥有十年经验的平台负责人，专注于无障碍出版工具、数据管道和国际团队协作。",
    headings: ["工作经历", "教育背景", "专业技能"],
    title: "高级平台工程师",
    subtitle: "示例出版公司",
    details: ["2020年1月", "2026年12月", "示例市"],
    bullets: [
      "负责将出版平台迁移到新架构，服务数千名编辑人员。",
      [
        { text: "将构建时间缩短了", emphasis: false, href: "" },
        { text: "百分之四十", emphasis: true, href: "" },
        { text: "，并发布了", emphasis: false, href: "" },
        {
          text: "公开报告",
          emphasis: false,
          href: "https://example.com/report?a=1&b=%E6%97%A5#work",
        },
        { text: "。", emphasis: false, href: "" },
      ],
      "项目经历：我负责开发、测试和维护系统（Verso），并改进质量。",
    ],
    link: "项目网站",
  },
  "zh-Hant-TW": {
    direction: "ltr",
    form: "tc",
    name: "範例姓名",
    place: "範例市",
    labels: { page: "第", of: "/" },
    summaryHeading: "個人簡介",
    summary:
      "擁有十年經驗的平台負責人，專注於無障礙出版工具、資料管線與國際團隊協作。",
    headings: ["工作經歷", "教育背景", "專業技能"],
    title: "資深平台工程師",
    subtitle: "範例出版公司",
    details: ["2020年1月", "2026年12月", "範例市"],
    bullets: [
      "負責將出版平台移轉至新架構，服務數千名編輯人員。",
      [
        { text: "將建置時間縮短了", emphasis: false, href: "" },
        { text: "百分之四十", emphasis: true, href: "" },
        { text: "，並發布", emphasis: false, href: "" },
        {
          text: "公開報告",
          emphasis: false,
          href: "https://example.com/report?a=1&b=%E6%97%A5#work",
        },
        { text: "。", emphasis: false, href: "" },
      ],
      "專案經歷：我負責開發、測試與維護系統（Verso），並改進品質。",
    ],
    link: "專案網站",
  },
  "ja-JP": {
    direction: "ltr",
    form: "jp",
    name: "例示 太郎",
    place: "例示市",
    labels: { page: "ページ", of: "/" },
    summaryHeading: "概要",
    summary:
      "アクセシブルな出版ツール、データ基盤、国際チームで十年の経験を持つプラットフォーム責任者です。",
    headings: ["職務経歴", "学歴", "スキル"],
    title: "上級プラットフォームエンジニア",
    subtitle: "例示出版株式会社",
    details: ["2020年1月", "2026年12月", "例示市"],
    bullets: [
      "数千人の編集者が利用する出版プラットフォームの移行を主導しました。",
      [
        { text: "ビルド時間を", emphasis: false, href: "" },
        { text: "四割", emphasis: true, href: "" },
        { text: "短縮し、", emphasis: false, href: "" },
        {
          text: "公開レポート",
          emphasis: false,
          href: "https://example.com/report?a=1&b=%E6%97%A5#work",
        },
        { text: "にまとめました。", emphasis: false, href: "" },
      ],
      "職務経歴：新しい仕組みを設計し、サービスの品質を改善しました。",
    ],
    link: "プロジェクトのサイト",
  },
  "ko-KR": {
    direction: "ltr",
    form: "kr",
    name: "예시 이름",
    place: "예시시",
    labels: { page: "페이지", of: "/" },
    summaryHeading: "소개",
    summary:
      "접근성 높은 출판 도구와 데이터 파이프라인, 국제 협업 분야에서 십 년의 경험을 쌓은 플랫폼 책임자입니다.",
    headings: ["경력 사항", "학력", "기술"],
    title: "수석 플랫폼 엔지니어",
    subtitle: "예시 출판사",
    details: ["2020년 1월", "2026년 12월", "예시시"],
    bullets: [
      "수천 명의 편집자가 사용하는 출판 플랫폼의 이전을 이끌었습니다.",
      [
        { text: "빌드 시간을 ", emphasis: false, href: "" },
        { text: "사십 퍼센트", emphasis: true, href: "" },
        { text: " 줄이고 ", emphasis: false, href: "" },
        {
          text: "공개 보고서",
          emphasis: false,
          href: "https://example.com/report?a=1&b=%E6%97%A5#work",
        },
        { text: "를 작성했습니다.", emphasis: false, href: "" },
      ],
      "漢字를 포함한 서비스 개발과 품질(品質) 개선을 담당했습니다.",
    ],
    link: "프로젝트 사이트",
  },
};

export const resumeLanguages = Object.keys(wording);

/** Build a resume whose length follows its entry count. */
export function resume(
  language,
  { entries = 2, settings = {}, layout, extra = "", bulletRepeat = 1 } = {},
) {
  const words = wording[language];
  const entry = (index) => ({
    title: words.title,
    subtitle: words.subtitle,
    details: words.details,
    achievements: Array.from(
      { length: bulletRepeat },
      () => words.bullets,
    ).flat(),
    links:
      index % 2
        ? []
        : [{ url: "https://example.com/project", label: words.link }],
  });
  const perSection = Math.max(1, Math.ceil(entries / 2));
  return {
    language,
    direction: words.direction,
    form: words.form,
    numbering: words.numbering,
    settings: { ...baseSettings, ...settings },
    layout,
    resumeName: `CV ${metacharacters}`,
    revision: 4,
    labels: words.labels,
    name: words.name,
    contacts: [
      { kind: "email", text: "alex@example.com" },
      { kind: "phone", text: "+1 (555) 0100" },
      { kind: "place", text: words.place },
      {
        kind: "link",
        text: words.link,
        url: "https://example.com/?name=A%20B&value=1#details",
      },
    ],
    summary: { heading: words.summaryHeading, text: words.summary + extra },
    sections: words.headings
      .slice(0, 2)
      .map((heading, at) => ({
        heading,
        entries: Array.from(
          { length: at ? Math.max(1, entries - perSection) : perSection },
          (_, index) => entry(index),
        ),
      }))
      .concat({
        heading: words.headings[2],
        entries: [{ achievements: words.bullets.slice(0, 1) }],
      }),
  };
}

/** Arabic, Cyrillic, Han, kana, Hangul, and Latin in one document. */
export function broadestResume() {
  const value = resume("ja-JP", { entries: 4 });
  value.sections[0].entries[0].achievements = [
    ...["ru-RU", "ar-SA", "ko-KR", "ja-JP", "en-US"].flatMap(
      (language) => wording[language].bullets,
    ),
  ];
  return value;
}

/** Logical source text in reading order, one block per placed field group. */
export function resumeText(value) {
  const rich = (text) =>
    typeof text === "string" ? text : text.map((span) => span.text).join("");
  const blocks = [value.name, value.contacts.map(({ text }) => text).join(" ")];
  blocks.push(value.summary.heading, rich(value.summary.text));
  const mark = { disc: "•", dash: "–", "hollow-circle": "" }[
    value.settings.bulletMarker
  ];
  for (const section of value.sections) {
    blocks.push(section.heading);
    for (const entry of section.entries) {
      if (entry.title) blocks.push(entry.title);
      if (entry.subtitle) blocks.push(entry.subtitle);
      if (entry.details) blocks.push(entry.details.join(" · "));
      for (const item of entry.achievements ?? [])
        blocks.push(`${mark} ${rich(item)}`.trim());
      for (const item of entry.links ?? []) blocks.push(item.label);
    }
  }
  return blocks;
}

/** Every distinct contact, achievement, and entry link in a resume, sorted. */
export function resumeLinks(value) {
  const links = value.contacts.flatMap(({ url }) => (url ? [url] : []));
  for (const section of value.sections)
    for (const entry of section.entries) {
      for (const item of entry.achievements ?? [])
        if (Array.isArray(item))
          links.push(...item.flatMap(({ href }) => (href ? [href] : [])));
      links.push(...(entry.links ?? []).map(({ url }) => url));
    }
  return [...new Set(links)].sort();
}
