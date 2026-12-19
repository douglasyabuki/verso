import { createCareerDocument, createEntry } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";

export const showcaseLinkAppearance = {
  icons: "on",
  arrangement: "side-by-side",
} as const;

export const showcaseUrls = [
  "https://example.com/atlas",
  "https://github.com/example/atlas",
];

/** A Standard showcase with translated labels and fixed selection order. */
export function showcaseWorkspace(language = "en-US") {
  const document = createCareerDocument(language);
  document.profile.fields[0].wording[language] = "Ana Silva";
  const section = document.sections.find(({ kind }) => kind === "projects")!;
  section.name = "Showcase";
  section.heading[language] = "Showcase";
  const entry = createEntry("projects");
  entry.fields[0].wording[language] = "Atlas";
  entry.links = showcaseUrls.map((url, index) => ({
    id: `atlas-${index}`,
    archived: false,
    url,
    label: {
      [language]: index ? "GitHub" : language === "pt-BR" ? "Site" : "Website",
    },
  }));
  section.entries = [entry];
  const resume = createResume(document, language);
  resume.name = "Project showcase";
  resume.selection = [
    {
      sectionId: section.id,
      entryIds: [entry.id],
      fieldIds: [entry.fields[0].id],
      achievementIds: [],
      linkIds: entry.links.map(({ id }) => id),
    },
  ];
  document.resumes = [resume];
  return { document, resume, section };
}
