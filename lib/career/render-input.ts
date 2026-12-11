import {
  contactRows,
  resolvedContactAlignment,
  templateSettings,
} from "@/lib/career/layout";
import {
  destinationKey,
  resolveLinkIcon,
  sameDestination,
} from "@/lib/career/link-icons";
import {
  HAN_FORM_LABELS,
  hanForm,
  pageDirection,
  uppercaseOutput,
} from "@/lib/career/output-text";
import {
  effectiveResume,
  profileContacts,
  requiredHeadingIds,
  resolveResumeWording,
} from "@/lib/career/resumes";
import { type RichText, wordingText } from "@/lib/career/wording";
import { urlError } from "@/lib/url-validation";
import repertoire from "@/tools/compiler-proof/renderer/repertoire.json";
import {
  packsFor,
  unsupportedSequences,
} from "@/tools/compiler-proof/renderer/repertoire.mjs";
import type {
  CareerDocument,
  CareerEntry,
  CareerField,
  CareerLink,
  ResumeOutputIssue,
  ResumeOutputTarget,
} from "@/types-and-constants/career";
import { SUMMARY_HEADING } from "@/types-and-constants/career";
import {
  LINK_BRAND_CODEPOINTS,
  WHATSAPP_BRAND,
} from "@/types-and-constants/link-icons";
import type {
  RendererContact,
  RendererEntry,
  RendererResume,
  RendererText,
} from "@/types-and-constants/renderer";

export type ResolvedResumeOutput = {
  ready: boolean;
  /** Blocking issues in output order, each routed to the field to fix. */
  issues: ResumeOutputIssue[];
  /** Renderer input; present only when ready. */
  input: RendererResume | null;
  /** Font packs the visible text needs, in load order. */
  packs: string[];
  /** Selected heading text and source in PDF order, including blank blockers. */
  headings: { fieldId: string; text: string; source: "career" | "custom" }[];
  /** Field provenance for visible paragraphs, outside the renderer digest. */
  provenance: { text: string; recordId: string; target: ResumeOutputTarget }[];
};

type OutputDocument = Pick<
  CareerDocument,
  "profile" | "summary" | "sections" | "resumes"
>;

/** The verified repertoire manifest every readiness check uses. */
export const REPERTOIRE_VERSION = repertoire.version;

const brandFace = "FontAwesome6Brands-Regular-400";
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
const reasons: Record<string, string> = {
  "unverified-character": "is not in the verified character set",
  "unverified-sequence": "combines marks in an unverified way",
};

/** Normalize a visible paragraph without splitting a grapheme at a style boundary.
 * @param value Selected wording before normalization.
 * @returns {RichText} NFC wording with formatting and link destinations retained. A grapheme uses the style of its first code point.
 * @example normalizeWording("Cafe\u0301") // "Café"
 */
function normalizeWording(value: RichText): RichText {
  if (typeof value === "string")
    return value.replace(/\r\n?/g, "\n").normalize("NFC");
  const content = wordingText(value);
  const result: Exclude<RichText, string> = [];
  let span = 0;
  let end = value[0]?.text.length ?? 0;
  for (const { segment, index } of graphemes.segment(content)) {
    while (index >= end) end += value[++span].text.length;
    const { bold, emphasis, href } = value[span];
    const text = segment.replace(/\r\n?/g, "\n").normalize("NFC");
    const last = result.at(-1);
    if (last?.emphasis === emphasis && last.href === href && last.bold === bold)
      last.text += text;
    else result.push({ text, emphasis, href, ...(bold && { bold }) });
  }
  return result.length === 1 &&
    !result[0].bold &&
    !result[0].emphasis &&
    !result[0].href
    ? result[0].text
    : result;
}

/** Keep the first selected link to each destination, in the selected order.
 * @param links Selected nonempty link destinations.
 * @returns A list of links that will occupy separate positions in output.
 * @example uniqueLinks([home, other, home]) // [home, other]
 */
function uniqueLinks<T extends { url: string }>(links: T[]): T[] {
  const seen = new Set<string>();
  return links.filter(({ url }) => {
    const key = destinationKey(url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Build a WhatsApp chat link from an international phone number.
 * @param phone The saved phone text, including its country code.
 * @returns The fixed HTTPS destination with digits only, or undefined for unsupported formats.
 * @example whatsAppPhoneUrl("+1 (202) 555-0147") // "https://api.whatsapp.com/send?phone=12025550147"
 */
function whatsAppPhoneUrl(phone: string): string | undefined {
  const digits = phone
    .trim()
    .replace(/^\+/, "")
    .replace(/[\s().-]/g, "");
  return /^[1-9][0-9]{1,14}$/.test(digits)
    ? `https://api.whatsapp.com/send?phone=${digits}`
    : undefined;
}

/** Resolve everything one resume shows, exactly once, for readiness and every PDF path.
 * Visible wording uses the resume's override first, then career wording with the
 * resume's exact tag; there is no fallback to another language or built-in text.
 * @param document Committed workspace, or a preview projection with draft values applied.
 * @param resumeId Resume to resolve.
 * @param revision Committed revision for PDF metadata, or null for an unsaved draft.
 * @returns {ResolvedResumeOutput} Issues in output order with field targets; when there are none, the complete renderer input and the font packs it needs.
 * @example resolveResumeOutput(document, resume.id, 4).input?.sections.length
 */
export function resolveResumeOutput(
  document: OutputDocument,
  resumeId: string,
  revision: number | null,
): ResolvedResumeOutput {
  const issues: ResumeOutputIssue[] = [];
  const stored = document.resumes.find((item) => item.id === resumeId);
  if (!stored)
    return {
      ready: false,
      input: null,
      packs: [],
      headings: [],
      provenance: [],
      issues: [
        {
          id: `${resumeId}:missing-resume`,
          code: "missing-resume",
          recordId: resumeId,
          message: "Resume not found.",
        },
      ],
    };
  const resume = effectiveResume(document, stored);
  const required = new Set(requiredHeadingIds(document, resume));
  const headings: ResolvedResumeOutput["headings"] = [];
  const tag = resume.language;
  const form = hanForm(tag, resume.hanForms);
  const wordingTarget = (fieldId: string): ResumeOutputTarget => ({
    destination: `resume-wording/${resumeId}`,
    fieldId,
  });
  const visible: ResolvedResumeOutput["provenance"] = [];
  /** Record visible text with the place its source can be edited. */
  const show = (text: string, recordId: string, target: ResumeOutputTarget) => {
    if (text) visible.push({ text, recordId, target });
    return text;
  };
  const wording = (id: string, values: Record<string, RichText>) =>
    normalizeWording(resolveResumeWording(resume, id, values));
  const missing = (
    code: ResumeOutputIssue["code"],
    recordId: string,
    message: string,
  ) =>
    issues.push({
      id: `${resumeId}:${code}:${recordId}`,
      code,
      recordId,
      message,
      target: wordingTarget(recordId),
    });
  const casing = (value: string) =>
    resume.layout.sectionCasing === "uppercase"
      ? uppercaseOutput(value, tag)
      : value;
  const plain = (
    id: string,
    values: Record<string, RichText>,
    heading = false,
  ) => {
    const raw = wordingText(wording(id, values)).trim();
    const text = heading ? casing(raw) : raw;
    if (heading)
      headings.push({
        fieldId: id,
        text,
        source: Object.hasOwn(resume.overrides, id) ? "custom" : "career",
      });
    return show(text, id, wordingTarget(id));
  };
  const link = (url: string, recordId: string, target: ResumeOutputTarget) => {
    const error = urlError(url);
    if (error)
      issues.push({
        id: `${resumeId}:invalid-link:${recordId}`,
        code: "invalid-link",
        recordId,
        message: `${url}: ${error}`,
        target,
      });
    return url;
  };

  const nameField = document.profile.fields.find(
    (field) => field.key === "fullName",
  )!;
  const name = plain(nameField.id, nameField.wording);
  if (!name)
    missing(
      "missing-wording",
      nameField.id,
      `Add full name wording in ${tag}.`,
    );

  const contacts = profileContacts(document, resume).map<RendererContact>(
    (item) => {
      const target = { destination: "profile", fieldId: item.id };
      const text = item.text.trim().normalize("NFC");
      show(text || (item.kind === "link" ? item.url : ""), item.id, target);
      if (item.kind === "link") {
        const icon = resolveLinkIcon(item);
        return {
          kind: "link",
          text,
          url: link(item.url, item.id, target),
          ...(icon === "website"
            ? {}
            : {
                icon: [brandFace, parseInt(LINK_BRAND_CODEPOINTS[icon], 16)],
              }),
        };
      }
      if (item.kind === "phone" && resume.layout.phoneWhatsApp === "on") {
        const url = whatsAppPhoneUrl(text);
        if (url)
          return {
            kind: "phone",
            text,
            url,
            icon: [brandFace, WHATSAPP_BRAND.codePoint],
          };
      }
      return {
        kind: item.kind === "location" ? "place" : item.kind,
        text,
      };
    },
  );

  let summary: RendererResume["summary"];
  const prose = wording(document.summary.id, document.summary.wording);
  if (required.has(SUMMARY_HEADING)) {
    const heading = plain(
      SUMMARY_HEADING,
      document.summary.heading ?? {},
      true,
    );
    if (!heading)
      missing(
        "missing-heading",
        SUMMARY_HEADING,
        `Summary: add a heading in ${tag}.`,
      );
    show(
      wordingText(prose),
      document.summary.id,
      wordingTarget(document.summary.id),
    );
    for (const span of typeof prose === "string" ? [] : prose)
      if (span.href)
        link(
          span.href,
          document.summary.id,
          wordingTarget(document.summary.id),
        );
    summary = { heading, text: prose };
  }

  const entryOf = (entryId: string) => {
    for (const section of document.sections) {
      const entry = section.entries.find((item) => item.id === entryId);
      if (entry) return entry;
    }
  };
  const factTarget = (entry: CareerEntry, field: CareerField) => ({
    destination: `entry/${entry.id}`,
    fieldId: field.id,
  });
  /** One field as a detail run: dates at their stored precision, URLs as links. */
  const detail = (
    entry: CareerEntry,
    field: CareerField,
  ): RendererText | null => {
    if (field.type === "text") {
      const text = plain(field.id, field.wording);
      return text ? { text } : null;
    }
    const value = field.fact.trim();
    if (!value) return null;
    if (field.type === "url")
      return {
        text: show(value, field.id, factTarget(entry, field)),
        url: link(value, field.id, factTarget(entry, field)),
        direction: "ltr",
      };
    show(value, field.id, factTarget(entry, field));
    // Email, phone, credential, and number facts are left-to-right runs.
    return { text: value, direction: "ltr" };
  };
  const linkRun = (item: CareerLink): RendererText => {
    const target = wordingTarget(item.id);
    const text = wordingText(wording(item.id, item.label)).trim();
    show(text || item.url, item.id, target);
    return {
      text,
      url: link(item.url, item.id, target),
    };
  };

  const sections: RendererResume["sections"] = [];
  for (const selection of resume.selection) {
    if (!required.has(selection.sectionId)) continue;
    const section = document.sections.find(
      (item) => item.id === selection.sectionId,
    )!;
    const label = section.name || section.kind;
    const heading = plain(section.id, section.heading, true);
    if (!heading)
      missing(
        "missing-heading",
        section.id,
        `${label}: add a section heading in ${tag}.`,
      );
    const entries: RendererEntry[] = [];
    for (const entryId of selection.entryIds) {
      const entry = section.entries.find((item) => item.id === entryId)!;
      const entryLabel = `${label} · ${entry.name || "Untitled entry"}`;
      const fields = selection.fieldIds
        .map((id) => entry.fields.find((field) => field.id === id))
        .filter((field) => field !== undefined);
      const links = uniqueLinks(
        selection.linkIds
          .map((id) => entry.links.find((item) => item.id === id))
          .filter((item): item is CareerLink => !!item?.url),
      );
      const title = fields.find((field) =>
        ["title", "degree"].includes(field.key),
      );
      const titleText = title ? plain(title.id, title.wording) : "";
      if (title && !titleText)
        missing(
          "missing-wording",
          title.id,
          `${entryLabel}: add selected ${title.key} wording in ${tag}.`,
        );
      const item: RendererEntry = {};
      if (section.kind === "languages") {
        if (titleText) item.lead = titleText;
        const level = fields.find((field) => field.key === "level");
        const levelRun = level ? detail(entry, level) : null;
        if (levelRun) item.details = [levelRun];
        const notes: RendererText[][] = [];
        for (const id of selection.evidenceIds ?? []) {
          const attachment = entry.evidence?.find((value) => value.id === id);
          const record = attachment && entryOf(attachment.entryId);
          if (!record) continue;
          const byKey = (key: string) =>
            record.fields.find((field) => field.key === key);
          const nameField = byKey("title");
          if (nameField && !plain(nameField.id, nameField.wording))
            missing(
              "missing-wording",
              nameField.id,
              `${entryLabel}: add the attached test or certificate name in ${tag}.`,
            );
          const recordLinks = uniqueLinks(
            record.links.filter((value) => !value.archived && value.url),
          );
          const website = byKey("url");
          const parts = [
            ...["title", "organization", "score", "issued"].map((key) => {
              const field = byKey(key);
              return field ? detail(record, field) : null;
            }),
            website?.fact &&
            !recordLinks.some((value) =>
              sameDestination(value.url, website.fact),
            )
              ? detail(record, website)
              : null,
            ...recordLinks.map(linkRun),
          ].filter((part): part is RendererText => !!part?.text || !!part?.url);
          if (parts.length) notes.push(parts);
        }
        if (notes.length) item.notes = notes;
      } else {
        if (titleText) item.title = titleText;
        const subtitle = fields.find((field) =>
          ["organization", "institution"].includes(field.key),
        );
        const subtitleText = subtitle
          ? plain(subtitle.id, subtitle.wording)
          : "";
        if (subtitleText) item.subtitle = subtitleText;
        const details = fields
          .filter(
            (field) =>
              field !== title &&
              field !== subtitle &&
              // A selected entry link to the same destination replaces the Website value.
              !(
                field.type === "url" &&
                links.some((value) => sameDestination(value.url, field.fact))
              ),
          )
          .map((field) => detail(entry, field))
          .filter((value): value is RendererText => !!value);
        if (details.length) item.details = details;
      }
      const achievements = selection.achievementIds
        .map((id) => entry.achievements.find((value) => value.id === id))
        .filter((value) => value !== undefined);
      for (const achievement of achievements) {
        const value = wording(achievement.id, achievement.wording);
        if (!wordingText(value).trim())
          missing(
            "missing-wording",
            achievement.id,
            `${entryLabel}: add selected achievement ${entry.achievements.indexOf(achievement) + 1} wording in ${tag}.`,
          );
        show(wordingText(value), achievement.id, wordingTarget(achievement.id));
        for (const span of typeof value === "string" ? [] : value)
          if (span.href)
            link(span.href, achievement.id, wordingTarget(achievement.id));
      }
      if (achievements.length)
        item.achievements = achievements.map((value) =>
          wording(value.id, value.wording),
        );
      if (links.length)
        item.links = links.map((value) => {
          const run = linkRun(value);
          return { url: run.url!, label: run.text };
        });
      entries.push(item);
    }
    sections.push({
      heading,
      ...(section.kind === "languages" ? { compact: true } : {}),
      entries,
    });
  }

  for (const item of visible) {
    const problems = unsupportedSequences(repertoire, item.text, form ?? "sc");
    if (!problems.length) continue;
    const listed = [...new Set(problems.map((problem) => problem.segment))]
      .slice(0, 5)
      .map(
        (segment) =>
          `“${segment}” (${Array.from(segment, (char) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ")})`,
      )
      .join(", ");
    issues.push({
      id: `${resumeId}:unsupported-text:${item.recordId}:${item.target.fieldId}`,
      code: "unsupported-text",
      recordId: item.recordId,
      message: `${listed} ${reasons[problems[0].reason] ?? "cannot be rendered"}. Replace or remove it.`,
      target: item.target,
    });
  }
  const unique = issues.filter(
    (issue, index) =>
      issues.findIndex((other) => other.id === issue.id) === index,
  );
  if (unique.length)
    return {
      ready: false,
      issues: unique,
      input: null,
      packs: [],
      headings,
      provenance: visible,
    };

  const rows = contactRows(contacts, resume.layout).map((row) => row.length);
  const contactAlignment = resolvedContactAlignment(resume.layout);
  const contactItemGap = resume.layout.contactItemGap;
  const hasMultipleOnRow = rows.some((size) => size > 1);
  return {
    ready: true,
    issues: [],
    headings,
    provenance: visible,
    packs: packsFor(
      visible.map(({ text }) => text),
      form,
    ),
    input: {
      language: tag,
      form,
      direction: pageDirection(tag),
      settings: templateSettings(resume.layout),
      layout: {
        contactSeparator: resume.layout.contactSeparator,
        contactRows: rows,
        contactRowGap: resume.layout.contactRowGap,
        ...(contacts.length &&
        contactAlignment !== resume.layout.headerAlignment &&
        (contactAlignment !== "space-between" || hasMultipleOnRow)
          ? { contactAlignment }
          : {}),
        ...(hasMultipleOnRow && typeof contactItemGap === "number"
          ? { contactItemGap }
          : {}),
      },
      name,
      revision,
      ...(summary ? { summary } : {}),
      sections,
      contacts,
      headingsCased: true,
      labels: { page: "", of: "/" },
    },
  };
}

/** Han forms setting labels, including automatic resolution for a tag.
 * @param tag Stored BCP 47 tag.
 * @returns {string} What "Automatic" resolves to for the tag, for the setting's description.
 * @example automaticHanForms("ja-JP") // "Japanese"
 */
export function automaticHanForms(tag: string): string {
  return HAN_FORM_LABELS[hanForm(tag) ?? "sc"];
}
