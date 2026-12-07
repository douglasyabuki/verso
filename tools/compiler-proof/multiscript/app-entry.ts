/** Integration fixtures: real career workspaces resolved by the application's
 * own code, bundled for Node (server fingerprint) and the browser (worker path).
 * Fictional content only. */
import {
  createCareerDocument,
  createEntry,
  validateDocument,
} from "@/lib/career/model";
import { outputFingerprint, type RendererIdentity } from "@/lib/career/output";
import { resolveResumeOutput } from "@/lib/career/render-input";
import { createResume } from "@/lib/career/resumes";
import type { RichText } from "@/lib/career/wording";
import type { CareerDocument } from "@/types-and-constants/career";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";

type Words = {
  name: string;
  city: string;
  summaryHeading: string;
  summary: RichText;
  experience: string;
  title: string;
  organization: string;
  achievement: RichText;
  link: string;
  languages: string;
  language: string;
  level: string;
  certificate: string;
};

const words: Record<string, Words> = {
  "en-US": {
    name: "Alex Example",
    city: "Example City",
    summaryHeading: "Summary",
    summary: "Platform lead for accessible publishing tools and data teams.",
    experience: "Experience",
    title: "Senior platform engineer",
    organization: "Example Publishing",
    achievement: [
      { text: "Cut build times by ", emphasis: false, href: "" },
      { text: "forty percent", emphasis: true, href: "" },
      { text: " across teams.", emphasis: false, href: "" },
    ],
    link: "Project report",
    languages: "Languages",
    language: "Portuguese",
    level: "Professional working",
    certificate: "Celpe-Bras",
  },
  "pt-BR": {
    name: "Alex Exemplo",
    city: "Cidade Exemplo",
    summaryHeading: "Resumo",
    summary: "Líder de plataforma para ferramentas de publicação acessíveis.",
    experience: "Experiência",
    title: "Engenheira de plataforma sênior",
    organization: "Editora Exemplo",
    achievement: "Reduzi o tempo de compilação em quarenta por cento.",
    link: "Relatório do projeto",
    languages: "Idiomas",
    language: "Inglês",
    level: "Fluente",
    certificate: "TOEFL iBT",
  },
  "es-ES": {
    name: "Álex Ejemplo",
    city: "Ciudad Ejemplo",
    summaryHeading: "Resumen",
    summary:
      "Responsable de plataforma con años de experiencia en publicación.",
    experience: "Experiencia",
    title: "Ingeniera de plataforma sénior",
    organization: "Editorial Ejemplo",
    achievement: "Reduje el tiempo de compilación un cuarenta por ciento.",
    link: "Informe del proyecto",
    languages: "Idiomas",
    language: "Inglés",
    level: "Nivel C1",
    certificate: "Cambridge C1 Advanced",
  },
  "fr-FR": {
    name: "Alex Exemple",
    city: "Ville Exemple",
    summaryHeading: "Profil",
    summary: "Responsable de plateforme : outils d’édition accessibles.",
    experience: "Expérience",
    title: "Ingénieure plateforme senior",
    organization: "Éditions Exemple",
    achievement: "J’ai réduit la durée de compilation de quarante pour cent.",
    link: "Rapport du projet",
    languages: "Langues",
    language: "Anglais",
    level: "Courant",
    certificate: "TOEIC",
  },
  "ru-RU": {
    name: "Алекс Пример",
    city: "Примерный город",
    summaryHeading: "О себе",
    summary: "Руководитель платформы, ста́ж в издательских инструментах.",
    experience: "Опыт работы",
    title: "Ведущий инженер платформы",
    organization: "Издательство «Пример»",
    achievement: "Сократила время сборки на сорок процентов.",
    link: "Отчёт о проекте",
    languages: "Языки",
    language: "Английский",
    level: "Свободно",
    certificate: "IELTS",
  },
  "ar-SA": {
    name: "ألكس مثال Alex",
    city: "مدينة المثال",
    summaryHeading: "الملخص",
    summary: "قائد منصة بخبرة ١٠ سنوات في أدوات النشر (API) وفرق Atlas.",
    experience: "الخبرة المهنية",
    title: "مهندس منصة أول",
    organization: "شركة المثال للنشر",
    achievement: "طَوَّرْتُ واجِهَةَ API لِفَرِيقِ Atlas وخفّضتُ زمن البناء بنسبة ٤٠٪.",
    link: "تقرير المشروع",
    languages: "اللغات",
    language: "الإنجليزية",
    level: "متقدم",
    certificate: "IELTS",
  },
  "zh-Hans-CN": {
    name: "李明 Alex",
    city: "示例市",
    summaryHeading: "个人简介",
    summary: "负责无障碍出版工具与数据团队的平台工程师。",
    experience: "工作经历",
    title: "高级平台工程师",
    organization: "示例出版公司",
    achievement: "将构建时间缩短了百分之四十。",
    link: "项目报告",
    languages: "语言",
    language: "英语",
    level: "流利",
    certificate: "雅思",
  },
  "zh-Hant-TW": {
    name: "李明 Alex",
    city: "示例市",
    summaryHeading: "個人簡介",
    summary: "負責無障礙出版工具與資料團隊的平台工程師。",
    experience: "工作經歷",
    title: "資深平台工程師",
    organization: "示例出版公司",
    achievement: "將建置時間縮短了百分之四十。",
    link: "專案報告",
    languages: "語言",
    language: "英語",
    level: "流利",
    certificate: "雅思",
  },
  "ja-JP": {
    name: "山田 アレックス",
    city: "例市",
    summaryHeading: "概要",
    summary: "アクセシブルな出版ツールとデータチームのプラットフォーム責任者。",
    experience: "職歴",
    title: "シニアプラットフォームエンジニア",
    organization: "サンプル出版株式会社",
    achievement: "ビルド時間を四十パーセント短縮しました。",
    link: "プロジェクト報告",
    languages: "言語",
    language: "英語",
    level: "ビジネスレベル",
    certificate: "TOEIC",
  },
  "ko-KR": {
    name: "김민 Alex",
    city: "예시시",
    summaryHeading: "요약",
    summary: "접근성 있는 출판 도구와 데이터 팀의 플랫폼 책임자입니다.",
    experience: "경력",
    title: "시니어 플랫폼 엔지니어",
    organization: "예시 출판사",
    achievement: "빌드 시간을 사십 퍼센트 단축했습니다.",
    link: "프로젝트 보고서",
    languages: "언어",
    language: "영어",
    level: "능숙",
    certificate: "TOEIC",
  },
  "x-team-glossary": {
    name: "Alex Example",
    city: "Example City",
    summaryHeading: "Team summary",
    summary: "Internal wording kept under a private-use tag.",
    experience: "Experience",
    title: "Platform engineer",
    organization: "Example Publishing",
    achievement: "Kept the glossary consistent across teams.",
    link: "Glossary",
    languages: "Languages",
    language: "English",
    level: "Native",
    certificate: "None",
  },
};

export type IntegrationCase = {
  tag: string;
  document: CareerDocument;
  resumeId: string;
  /** Visible strings the PDF's text must contain, in output order. */
  expected: string[];
};

const text = (value: RichText) =>
  typeof value === "string" ? value : value.map((span) => span.text).join("");

/** One complete workspace for a tag: profile, summary with its heading,
 * an experience entry with dates and a link, and a spoken language with an
 * attached certificate.
 * @param tag Content language, stored exactly.
 * @returns The validated workspace, its resume, and the strings it must show.
 */
export function integrationCase(tag: string): IntegrationCase {
  const w = words[tag];
  const document = createCareerDocument(tag);
  const profile = (key: string) =>
    document.profile.fields.find((field) => field.key === key)!;
  profile("fullName").wording[tag] = w.name;
  profile("email").fact = "alex@example.com";
  profile("phone").fact = "+1 555 0100";
  profile("city").wording[tag] = w.city;
  (document.summary.heading ??= {})[tag] = w.summaryHeading;
  document.summary.wording[tag] = w.summary;
  const experience = document.sections.find(
    (section) => section.kind === "experience",
  )!;
  experience.heading[tag] = w.experience;
  const job = createEntry("experience");
  job.name = "Example job";
  const field = (key: string) => job.fields.find((item) => item.key === key)!;
  field("title").wording[tag] = w.title;
  field("organization").wording[tag] = w.organization;
  field("start").fact = "2020-01";
  field("end").fact = "2026-11-05";
  job.achievements.push({
    id: crypto.randomUUID(),
    archived: false,
    wording: { [tag]: w.achievement },
  });
  job.links.push({
    id: crypto.randomUUID(),
    archived: false,
    url: "https://example.com/report",
    label: { [tag]: w.link },
  });
  experience.entries.push(job);
  const certifications = document.sections.find(
    (section) => section.kind === "certifications",
  )!;
  const certificate = createEntry("certifications");
  certificate.fields.find((item) => item.key === "title")!.wording[tag] =
    w.certificate;
  certificate.fields.find((item) => item.key === "issued")!.fact = "2024";
  certifications.entries.push(certificate);
  const spoken = createEntry("languages");
  spoken.fields.find((item) => item.key === "title")!.wording[tag] = w.language;
  spoken.fields.find((item) => item.key === "level")!.wording[tag] = w.level;
  const evidenceId = crypto.randomUUID();
  spoken.evidence = [
    { id: evidenceId, entryId: certificate.id, archived: false },
  ];
  document.sections.push({
    id: crypto.randomUUID(),
    kind: "languages",
    icon: defaultSectionIcons.languages,
    name: "Languages",
    heading: { [tag]: w.languages },
    archived: false,
    entries: [spoken],
  });
  const languages = document.sections.at(-1)!;
  const resume = createResume(document, tag);
  resume.name = `Integration ${tag}`;
  resume.summaryIncluded = true;
  resume.profileSelection = [profile("email").id, profile("city").id];
  resume.layout.pageNumbering = "shown";
  resume.layout.pageNumberFormat = "page-x-of-y";
  resume.selection = [
    {
      sectionId: experience.id,
      entryIds: [job.id],
      fieldIds: job.fields.map((item) => item.id),
      achievementIds: job.achievements.map((item) => item.id),
      linkIds: job.links.map((item) => item.id),
    },
    {
      sectionId: languages.id,
      entryIds: [spoken.id],
      fieldIds: spoken.fields.map((item) => item.id),
      achievementIds: [],
      linkIds: [],
      evidenceIds: [evidenceId],
    },
  ];
  document.resumes.push(resume);
  return {
    tag,
    document: validateDocument(document),
    resumeId: resume.id,
    expected: [
      w.name,
      "alex@example.com",
      w.city,
      w.summaryHeading,
      text(w.summary),
      w.experience,
      w.title,
      w.organization,
      text(w.achievement),
      w.link,
      w.languages,
      w.language,
      w.level,
      w.certificate,
    ],
  };
}

export const integrationTags = Object.keys(words);

/** Resolve a case exactly as the preview worker and the server do. */
export function resolveCase(item: IntegrationCase, revision: number | null) {
  return resolveResumeOutput(item.document, item.resumeId, revision);
}

/** The fingerprint for a resolved case against one renderer identity. */
export function fingerprintCase(
  item: IntegrationCase,
  identity: RendererIdentity,
) {
  const resolved = resolveCase(item, 7);
  if (!resolved.input)
    throw new Error(
      `${item.tag}: ${resolved.issues.map((issue) => issue.message).join("; ")}`,
    );
  return outputFingerprint(resolved.input, resolved.packs, identity);
}
