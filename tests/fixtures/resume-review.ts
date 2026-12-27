import { createCareerDocument, createEntry } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import type { CareerEntry } from "@/types-and-constants/career";

const language = "en-US";
const achievement = {
  id: "deployment_checks",
  label: "Achievement 1",
  shared: "Built automated deployment checks.",
  override: "Automated deployment checks with GitHub Actions.",
};

const included = [
  {
    sectionId: "experience",
    kind: "experience",
    label: "Experience",
    entries: [
      {
        entryId: "northwind",
        label: "Northwind Labs",
        values: [
          ["title", "Title", "Software Engineer"],
          ["organization", "Organization", "Northwind Labs"],
          ["start", "Start date", "2023-04"],
        ],
      },
    ],
  },
  {
    sectionId: "education",
    kind: "education",
    label: "Education",
    entries: [
      {
        entryId: "college",
        label: "Harbor State College",
        values: [
          ["degree", "Degree / qualification", "B.S. Computer Science"],
          ["institution", "Institution", "Harbor State College"],
          ["end", "End date", "2022-06"],
        ],
      },
    ],
  },
  {
    sectionId: "skills",
    kind: "skills",
    label: "Skills",
    entries: [
      {
        entryId: "typescript",
        label: "TypeScript",
        values: [["title", "Title", "TypeScript"]],
      },
      {
        entryId: "postgresql",
        label: "PostgreSQL",
        values: [["title", "Title", "PostgreSQL"]],
      },
    ],
  },
] as const;

const projects = [
  {
    entryId: "release_dashboard",
    label: "Release dashboard",
    technologies: "TypeScript, PostgreSQL",
    detail: "Built an internal dashboard for tracking failed deployments.",
    url: "https://example.org/release-dashboard",
  },
  {
    entryId: "deployment_monitor",
    label: "Deployment monitor",
    technologies: "TypeScript, GitHub Actions",
    detail:
      "Added a workflow that checks deployment health and reports failures.",
    url: "https://example.org/deployment-monitor",
  },
  {
    entryId: "private_project",
    label: "Private finance tracker",
    technologies: "Private technology sentinel",
    detail: "Private detail sentinel",
    url: "https://example.org/private-sentinel",
  },
] as const;

export const reviewTrialPosting = `Software Engineer — Developer Productivity

Build internal TypeScript and PostgreSQL tools, maintain GitHub Actions workflows,
improve deployment reliability and communicate measurable engineering outcomes.`;

function fillEntry(
  entry: CareerEntry,
  id: string,
  label: string,
  values: readonly (readonly [string, string, string])[],
) {
  entry.id = id;
  entry.name = label;
  for (const field of entry.fields) {
    field.id = `${id}_${field.key}`;
    const value = values.find(([key]) => key === field.key)?.[2];
    if (!value) continue;
    if (field.type === "date") field.fact = value;
    else field.wording[language] = value;
  }
  return entry;
}

export function resumeReviewWorkspace() {
  const document = createCareerDocument(language);
  document.profile.fields[0].wording[language] = "Alex Morgan";
  document.profile.fields[1].fact = "alex.morgan@example.org";

  for (const { sectionId, kind, entries } of included) {
    const section = document.sections.find((section) => section.kind === kind)!;
    section.id = sectionId;
    section.entries = entries.map(({ entryId, label, values }) =>
      fillEntry(createEntry(kind), entryId, label, values),
    );
  }
  const northwind = document.sections[0].entries[0];
  northwind.achievements.push({
    id: achievement.id,
    archived: false,
    wording: { [language]: achievement.shared },
  });
  const projectSection = document.sections.find(
    ({ kind }) => kind === "projects",
  )!;
  projectSection.id = "projects";
  projectSection.entries = projects.map(
    ({ entryId, label, technologies, detail, url }) => {
      const entry = fillEntry(createEntry("projects"), entryId, label, [
        ["title", "Title", label],
        ["technologies", "Technologies", technologies],
      ]);
      entry.achievements.push({
        id: `${entryId}_detail`,
        archived: false,
        wording: { [language]: detail },
      });
      entry.links.push({
        id: `${entryId}_link`,
        archived: false,
        label: { [language]: "Repository" },
        url,
      });
      return entry;
    },
  );

  const resume = createResume(document, language);
  resume.id = "software_engineer";
  resume.name = "Software Engineer";
  resume.profileSelection = [document.profile.fields[1].id];
  resume.selection = included.map(({ sectionId, entries }) => ({
    sectionId,
    entryIds: entries.map(({ entryId }) => entryId),
    fieldIds: entries.flatMap(({ entryId, values }) =>
      values.map(([key]) => `${entryId}_${key}`),
    ),
    achievementIds: sectionId === "experience" ? [achievement.id] : [],
    linkIds: [],
  }));
  resume.overrides[achievement.id] = achievement.override;
  Object.assign(resume.layout, {
    fontSize: 12,
    lineHeight: 1.35,
    marginLeft: 35,
    marginRight: 35,
    sectionGap: 8,
    entryGap: 18,
    targetPages: 2,
  });
  document.resumes = [resume];
  return { document, resume };
}

/** Two resumes in different languages that share the Release dashboard link; the second overrides its label. */
export function bilingualReviewWorkspace() {
  const { document, resume } = resumeReviewWorkspace();
  const portuguese = "pt-BR";
  document.languages.push({ tag: portuguese, active: true });
  document.profile.fields[0].wording[portuguese] = "Alex Morgan";
  const section = document.sections.find(({ id }) => id === "projects")!;
  section.heading[portuguese] = "Projetos";
  const entry = section.entries[0];
  entry.fields.find(({ key }) => key === "title")!.wording[portuguese] =
    "Painel de versões";
  entry.links[0].label[portuguese] = "Repositório";
  const selection = {
    sectionId: "projects",
    entryIds: [entry.id],
    fieldIds: [`${entry.id}_title`],
    achievementIds: [],
    linkIds: [`${entry.id}_link`],
  };
  resume.selection.push(selection);
  const other = createResume(document, portuguese);
  other.id = "engenharia";
  other.name = "Engenharia de Software";
  other.profileSelection = [...(resume.profileSelection ?? [])];
  other.selection = [structuredClone(selection)];
  other.overrides = { [`${entry.id}_link`]: "Código do painel" };
  document.resumes = [resume, other];
  return { document, resume, other };
}

const layoutReference = [
  {
    key: "paper",
    group: "Page & margins",
    label: "Paper",
    choices: { a4: "A4", letter: "US Letter" },
  },
  ...["Top", "Bottom", "Left", "Right"].map((side) => ({
    key: `margin${side}`,
    group: "Page & margins",
    label: `${side} margin`,
    unit: "mm",
    min: 10,
    max: 35,
    increment: 0.1,
  })),
  {
    key: "targetPages",
    group: "Page & margins",
    label: "Page warning threshold",
    unit: "pages",
    min: 1,
    max: 10,
    increment: 1,
    description: "Controls warnings. Does not fit or remove content.",
  },
  {
    key: "font",
    group: "Text",
    label: "Font family",
    choices: {
      inter: "Inter",
      "source-sans": "Source Sans 3",
      "source-serif": "Source Serif 4",
    },
  },
  {
    key: "fontSize",
    group: "Text",
    label: "Text size",
    unit: "pt",
    min: 9,
    max: 12,
    increment: 0.5,
  },
  {
    key: "lineHeight",
    group: "Text",
    label: "Line height",
    unit: "×",
    min: 1,
    max: 1.4,
    increment: 0.05,
  },
  {
    key: "sectionGap",
    group: "Section headings",
    label: "Section spacing",
    unit: "mm",
    min: 0,
    max: 8,
    increment: 0.1,
  },
  {
    key: "entryGap",
    group: "Entries",
    label: "Entry spacing",
    unit: "pt",
    min: 0,
    max: 24,
    increment: 0.1,
    auto: {
      value: "template-default",
      label: "Auto",
      description: "The template uses 0.7 times the body text size.",
    },
  },
  {
    key: "dateFormat",
    group: "Entries",
    label: "Date format",
    choices: {
      "year-first": "Year first",
      "day-first": "Day first",
      "month-first": "Month first",
    },
  },
  {
    key: "pageBreaks",
    group: "Arrangement & page breaks",
    label: "Page breaks",
    scope: "section",
    choices: {
      automatic: "Automatic",
      entries: "Keep each entry together",
      section: "Keep section together",
    },
  },
  {
    key: "arrangements",
    group: "Arrangement & page breaks",
    label: "Arrangement",
    scope: "section",
    choicesBySection: true,
    description:
      "Sets which entry fields share a line. Every choice keeps all fields.",
  },
];

const arrangementChoices = {
  experience: {
    standard: "Standard",
    "role-first": "Role first",
    "company-first": "Company first",
    compact: "Compact",
  },
  education: {
    standard: "Standard",
    "school-first": "School first",
    "degree-first": "Degree first",
    compact: "Compact",
  },
  skills: { standard: "Standard", "level-beside": "Level beside skill" },
};

/** Independent handoff sample, constructed before implementing the export projection. */
export function reviewTrialJson(revision: number, pdfAvailable: boolean) {
  const { resume } = resumeReviewWorkspace();
  const {
    paper,
    font,
    fontSize,
    lineHeight,
    marginTop,
    marginBottom,
    marginLeft,
    marginRight,
    sectionGap,
    entryGap,
    targetPages,
    dateFormat = "year-first",
  } = resume.layout;
  return {
    format: "verso.resume-review",
    schemaVersion: 1,
    resume: {
      id: resume.id,
      name: resume.name,
      language: resume.language,
      revision,
      template: resume.template,
    },
    review: {
      id: "a7k3",
      pdfAvailable,
      profileIncluded: false,
      areas: [
        "Wording",
        "Content & order",
        ...(pdfAvailable ? ["Layout"] : []),
      ],
    },
    content: included.map(({ sectionId, kind, label, entries }) => ({
      sectionId,
      kind,
      label,
      heading: {
        id: sectionId,
        shared: !pdfAvailable && kind === "experience" ? "" : label,
        effective: !pdfAvailable && kind === "experience" ? "" : label,
      },
      entries: entries.map(({ entryId, label, values }) => ({
        entryId,
        label,
        fields: values.map(([key, label, value]) => ({
          id: `${entryId}_${key}`,
          label,
          ...(key === "start" || key === "end"
            ? { fact: value }
            : { shared: value, effective: value }),
        })),
        ...(entryId === "northwind"
          ? {
              achievements: [
                { ...achievement, effective: achievement.override },
              ],
            }
          : {}),
      })),
    })),
    additionalCareerDetails: projects
      .slice(0, 2)
      .map(({ entryId, label, technologies, detail, url }) => ({
        sectionId: "projects",
        sectionLabel: "Projects",
        entryId,
        label,
        includedInResume: false,
        fields: [
          { id: `${entryId}_title`, label: "Title", shared: label },
          {
            id: `${entryId}_technologies`,
            label: "Technologies",
            shared: technologies,
          },
        ],
        achievements: [
          {
            id: `${entryId}_detail`,
            label: "Project detail 1",
            shared: detail,
          },
        ],
        links: [{ id: `${entryId}_link`, label: "Repository", url }],
      })),
    ...(pdfAvailable && {
      layout: {
        paper,
        font,
        fontSize,
        lineHeight,
        marginTop,
        marginBottom,
        marginLeft,
        marginRight,
        sectionGap,
        entryGap,
        targetPages,
        dateFormat,
        pageBreaks: included.map(({ sectionId, label }) => ({
          sectionId,
          label,
          value: "automatic",
        })),
        arrangements: included.map(({ sectionId, kind, label }) => ({
          sectionId,
          label,
          value: "standard",
          choices: arrangementChoices[kind],
          separateEntryIds: [],
        })),
      },
      layoutReference,
    }),
    readinessIssues: pdfAvailable
      ? []
      : [
          {
            code: "missing-heading",
            label: "Experience heading",
            fieldId: "experience",
            area: "Wording",
          },
        ],
  };
}
