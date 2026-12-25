import { credentialCaptions } from "@/lib/career/credential-captions";
import { joinDateRange } from "@/lib/career/date";
import {
  defaultEntryStyle,
  effectiveEntryRule,
  effectiveFieldColor,
  effectiveFieldWeight,
  type EntryPlacement,
  hasEntryArrangements,
  lineAlignment,
  sectionKeep,
} from "@/lib/career/entry-layout";
import { resolveEvidenceDetails } from "@/lib/career/evidence-details";
import {
  contactRows,
  resolvedContactAlignment,
  templateSettings,
} from "@/lib/career/layout";
import {
  resolveLinkIcon,
  sameDestination,
  uniqueLinks,
} from "@/lib/career/link-icons";
import {
  HAN_FORM_LABELS,
  hanForm,
  pageDirection,
  uppercaseOutput,
} from "@/lib/career/output-text";
import {
  currentRoleLabel,
  effectiveResume,
  profileContacts,
  requiredHeadingIds,
  resolveResumeWording,
} from "@/lib/career/resumes";
import { type RichText, wordingText } from "@/lib/career/wording";
import { pdfColorHex } from "@/lib/output/colors";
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
  CareerResume,
  ResumeOutputIssue,
  ResumeOutputTarget,
} from "@/types-and-constants/career";
import {
  CREDENTIAL_CAPTIONS,
  CURRENT_ROLE_WORDING,
  SUMMARY_HEADING,
} from "@/types-and-constants/career";
import { dateAppearanceDefaults } from "@/types-and-constants/layout";
import {
  LINK_BRAND_CODEPOINTS,
  WHATSAPP_BRAND,
} from "@/types-and-constants/link-icons";
import type {
  RendererContact,
  RendererEntry,
  RendererEntryGroup,
  RendererEntryRow,
  RendererLink,
  RendererResume,
  RendererText,
} from "@/types-and-constants/renderer";

export type ResolvedResumeOutput = {
  ready: boolean;
  /** Blocking issues in output order, each routed to the field to fix. */
  issues: ResumeOutputIssue[];
  /** Renderer input; present only when ready. */
  input: RendererResume | null;
  /** Resolved renderer content, even when readiness blocks compilation. */
  resolved: RendererResume | null;
  /** Font packs the visible text needs, in load order. */
  packs: string[];
  /** Selected heading text and source in PDF order, including blank blockers. */
  headings: { fieldId: string; text: string; source: "career" | "custom" }[];
  /** Field provenance for visible paragraphs, outside the renderer digest. */
  provenance: { text: string; recordId: string; target: ResumeOutputTarget }[];
  /** Clickable destinations by record, outside the renderer digest. */
  destinations: { recordId: string; url: string }[];
  /** Visible formatted prose by record; plain prose appears only in provenance. */
  formatted: { recordId: string; value: Exclude<RichText, string> }[];
};

type OutputDocument = Pick<
  CareerDocument,
  "profile" | "summary" | "sections" | "resumes"
>;

type CustomRule = Exclude<ReturnType<typeof effectiveEntryRule>, "standard">;

/** Format a Gregorian career date for a resume or its entry arrangement sample.
 * @param value Blank or a committed date in year, month, or day precision.
 * @param layout The viewing resume's optional date display settings.
 * @returns {string} The visible numeric date, or an empty string for a blank date.
 * @example formatResumeDate("2024-04-09", { dateFormat: "day-first" }) // "09/04/2024"
 */
export function formatResumeDate(
  value: string,
  {
    dateFormat = dateAppearanceDefaults.dateFormat,
    showDateDay = dateAppearanceDefaults.showDateDay,
  }: Pick<CareerResume["layout"], "dateFormat" | "showDateDay">,
): string {
  const [year, month, day] = value.split("-");
  if (!month) return year;
  const withDay = day && showDateDay === "on";
  if (dateFormat === "day-first" || dateFormat === "month-first") {
    if (!withDay) return `${month}/${year}`;
    return dateFormat === "day-first"
      ? `${day}/${month}/${year}`
      : `${month}/${day}/${year}`;
  }
  return withDay ? `${year}-${month}-${day}` : `${year}-${month}`;
}

/** Place resolved content on arranged lines and append selected values that have no line.
 * @param rule Ordered custom lines and blocks.
 * @param values Resolved scalar values in selection order.
 * @param entry Resolved full-width blocks in selection order.
 * @returns Nonempty typed renderer rows with no career record identities.
 * @example placeEntryRows([], new Map([["title", {text: "Designer"}]]), {})
 */
function placeEntryRows(
  rule: CustomRule,
  values: Map<string, RendererText>,
  entry: RendererEntry,
): RendererEntryRow[] {
  const result: RendererEntryRow[] = [];
  const remaining = new Map(values);
  const blocks: Partial<
    Record<"details" | "evidence" | "links", RendererEntryRow>
  > = {
    ...(entry.achievements?.length && {
      details: { type: "details", items: entry.achievements },
    }),
    ...(entry.notes?.length && {
      evidence: { type: "evidence", items: entry.notes },
    }),
    ...(entry.links?.length && {
      links: { type: "links", items: entry.links },
    }),
  };
  const take = (
    placements: EntryPlacement[],
    separator: RendererEntryGroup["separator"],
  ): RendererEntryGroup => ({
    separator,
    fields: placements.flatMap(({ fieldKey, style }) => {
      const value = remaining.get(fieldKey);
      remaining.delete(fieldKey);
      return value ? [{ ...value, style }] : [];
    }),
  });
  for (const item of rule) {
    if (item.type === "block") {
      const block = blocks[item.block];
      if (block) result.push(block);
      delete blocks[item.block];
      continue;
    }
    // Alignment follows the sides that still hold values after deselection.
    const start = take(item.start, item.separator);
    const end = take(item.end, item.separator);
    const alignment = lineAlignment({
      start: start.fields,
      end: end.fields,
      centered: item.centered,
    });
    if (alignment === "paired")
      result.push({ type: "inline", alignment, start, end });
    else if (alignment === "end")
      result.push({ type: "inline", alignment, start: end });
    else if (alignment) result.push({ type: "inline", alignment, start });
  }
  for (const [key, value] of remaining)
    result.push({
      type: "inline",
      alignment: "start",
      start: {
        separator: "space",
        fields: [{ ...value, style: defaultEntryStyle(key) }],
      },
    });
  for (const block of ["details", "evidence", "links"] as const) {
    const value = blocks[block];
    if (value) result.push(value);
  }
  return result;
}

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
      resolved: null,
      packs: [],
      headings: [],
      provenance: [],
      destinations: [],
      formatted: [],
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
  const captionDefaults = credentialCaptions(tag);
  const ongoingLabel = currentRoleLabel(resume);
  const form = hanForm(tag, resume.hanForms);
  const wordingTarget = (fieldId: string): ResumeOutputTarget => ({
    destination: `resume-wording/${resumeId}`,
    fieldId,
  });
  const visible: ResolvedResumeOutput["provenance"] = [];
  const destinations: ResolvedResumeOutput["destinations"] = [];
  const formatted: ResolvedResumeOutput["formatted"] = [];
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
    if (url) destinations.push({ recordId, url });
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
        if (url) destinations.push({ recordId: item.id, url });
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
    if (typeof prose !== "string")
      formatted.push({ recordId: document.summary.id, value: prose });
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
  /** Resolve one field into visible detail text and any link destination. */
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
    const target = factTarget(entry, field);
    if (field.type === "url")
      return {
        text: show(value, field.id, target),
        url: link(value, field.id, target),
        direction: "ltr",
      };
    if (field.type === "date")
      return {
        text: show(formatResumeDate(value, resume.layout), field.id, target),
        direction: "ltr",
        keepTogether: true,
      };
    // Email, phone, credential, and number facts are left-to-right runs.
    return { text: show(value, field.id, target), direction: "ltr" };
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
    const linkAppearance = resume.layout.entryLayouts?.sections.find(
      ({ sectionId }) => sectionId === section.id,
    )?.linkAppearance;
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
      const ongoing = section.kind === "experience" && entry.ongoing;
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
      const subtitle = fields.find((field) =>
        ["organization", "institution"].includes(field.key),
      );
      const scalarRuns = new Map<string, RendererText>();
      const scalarFields = [
        ...[title, subtitle].filter((field) => field !== undefined),
        ...fields.filter((field) => field !== title && field !== subtitle),
      ];
      for (const field of scalarFields) {
        // The selected labeled link owns a shared Website destination.
        if (
          field.type === "url" &&
          links.some((value) => sameDestination(value.url, field.fact))
        )
          continue;
        if (ongoing && field.key === "end") {
          const text = show(
            ongoingLabel,
            CURRENT_ROLE_WORDING,
            wordingTarget(CURRENT_ROLE_WORDING),
          );
          if (text) scalarRuns.set("end", { text });
          continue;
        }
        const run = detail(entry, field);
        if (run) scalarRuns.set(field.key, run);
      }
      if (
        section.kind === "certifications" &&
        resume.layout.credentialDateCaptions === "on"
      ) {
        for (const [index, key] of ["issued", "expires"].entries()) {
          const run = scalarRuns.get(key);
          if (!run) continue;
          const id = CREDENTIAL_CAPTIONS[index];
          const caption = plain(id, { [tag]: captionDefaults[id] });
          if (caption) scalarRuns.set(key, { ...run, caption });
        }
      }
      /** The uppercase override a field prints with, if any. */
      const fieldColor = (key: string) => {
        const color = effectiveFieldColor(
          resume.layout.entryLayouts,
          section.id,
          entry.id,
          key === "start" || key === "end" ? "dateRange" : key,
        );
        return color ? (pdfColorHex(color.value) ?? undefined) : undefined;
      };
      const fieldWeight = (key: string) =>
        effectiveFieldWeight(
          resume.layout.entryLayouts,
          section.id,
          entry.id,
          key === "start" || key === "end" ? "dateRange" : key,
        );
      for (const [key, run] of scalarRuns) {
        // Clickable text stays under Link color.
        const color = run.url ? undefined : fieldColor(key);
        const weight = fieldWeight(key);
        if (color || weight)
          scalarRuns.set(key, {
            ...run,
            ...(color && { color }),
            ...(weight && { weight }),
          });
      }
      const start = scalarRuns.get("start");
      const end = scalarRuns.get("end");
      const range = joinDateRange(start?.text, end?.text);
      const rangeColor = fieldColor("dateRange");
      const rangeWeight = fieldWeight("dateRange");
      const dateRange: RendererText = {
        text: range,
        direction: ongoing && !start ? "auto" : "ltr",
        ...(!(ongoing && end) && { keepTogether: true }),
        ...(rangeColor && { color: rangeColor }),
        ...(rangeWeight && { weight: rangeWeight }),
      };
      const titleText = title ? (scalarRuns.get(title.key)?.text ?? "") : "";
      if (title && !titleText)
        missing(
          "missing-wording",
          title.id,
          `${entryLabel}: add selected ${title.key} wording in ${tag}.`,
        );
      const item: RendererEntry = {};
      if (section.kind === "languages") {
        if (titleText) item.lead = titleText;
        const leadColor = title && titleText && fieldColor(title.key);
        if (leadColor) item.leadColor = leadColor;
        const leadWeight = title && titleText && fieldWeight(title.key);
        if (leadWeight) item.leadWeight = leadWeight;
        const levelRun = scalarRuns.get("level");
        if (levelRun) item.details = [levelRun];
        const notes: RendererText[][] = [];
        for (const id of selection.evidenceIds ?? []) {
          const attachment = entry.evidence?.find((value) => value.id === id);
          const record = attachment && entryOf(attachment.entryId);
          if (!record) continue;
          const {
            name: nameField,
            fields: recordFields,
            links: recordLinks,
          } = resolveEvidenceDetails(
            record,
            selection.hiddenEvidenceDetails?.[id],
          );
          const testName = nameField ? detail(record, nameField) : null;
          if (nameField && !testName)
            missing(
              "missing-wording",
              nameField.id,
              `${entryLabel}: add the attached test or certificate name in ${tag}.`,
            );
          const parts = [
            testName,
            ...recordFields.map((field) => detail(record, field)),
            ...recordLinks.map(linkRun),
          ].filter((part): part is RendererText => !!part?.text || !!part?.url);
          if (parts.length) notes.push(parts);
        }
        if (notes.length) item.notes = notes;
      } else {
        if (titleText) item.title = titleText;
        const titleColor = title && titleText && fieldColor(title.key);
        if (titleColor) item.titleColor = titleColor;
        const titleWeight = title && titleText && fieldWeight(title.key);
        if (titleWeight) item.titleWeight = titleWeight;
        const subtitleText = subtitle ? scalarRuns.get(subtitle.key)?.text : "";
        if (subtitleText) item.subtitle = subtitleText;
        const subtitleColor =
          subtitle && subtitleText && fieldColor(subtitle.key);
        if (subtitleColor) item.subtitleColor = subtitleColor;
        const subtitleWeight =
          subtitle && subtitleText && fieldWeight(subtitle.key);
        if (subtitleWeight) item.subtitleWeight = subtitleWeight;
        const currentDateSlot =
          ongoing &&
          fields.find(
            ({ key }) =>
              (key === "start" || key === "end") && scalarRuns.has(key),
          );
        const details = fields
          .filter((field) => field !== title && field !== subtitle)
          .flatMap((field) => {
            if (ongoing && (field.key === "start" || field.key === "end"))
              return field === currentDateSlot ? [dateRange] : [];
            const run = scalarRuns.get(field.key);
            return run ? [run] : [];
          });
        if (details.length) item.details = details;
      }
      const achievements = selection.achievementIds
        .map((id) => entry.achievements.find((value) => value.id === id))
        .filter((value) => value !== undefined);
      const resolvedAchievements = achievements.flatMap((achievement) => {
        const value = wording(achievement.id, achievement.wording);
        if (!wordingText(value).trim())
          missing(
            "missing-wording",
            achievement.id,
            `${entryLabel}: add selected achievement ${entry.achievements.indexOf(achievement) + 1} wording in ${tag}.`,
          );
        show(wordingText(value), achievement.id, wordingTarget(achievement.id));
        if (typeof value !== "string")
          formatted.push({ recordId: achievement.id, value });
        for (const span of typeof value === "string" ? [] : value)
          if (span.href)
            link(span.href, achievement.id, wordingTarget(achievement.id));
        return wordingText(value).trim() ? [value] : [];
      });
      if (resolvedAchievements.length) item.achievements = resolvedAchievements;
      if (links.length)
        item.links = links.map<RendererLink>((value) => {
          const run = linkRun(value);
          const result: RendererLink = { url: run.url!, label: run.text };
          if (linkAppearance?.icons) {
            const icon = resolveLinkIcon(value);
            result.glyph =
              icon === "website"
                ? ["FontAwesome5Free-Solid-900", 0xf0c1]
                : [brandFace, parseInt(LINK_BRAND_CODEPOINTS[icon], 16)];
          }
          return result;
        });
      const rule = effectiveEntryRule(
        resume.layout.entryLayouts,
        section.id,
        entry.id,
      );
      if (rule === "standard") {
        entries.push(item);
      } else {
        const selected = new Map<string, RendererText>();
        for (const field of fields) {
          const run = scalarRuns.get(field.key);
          if (!run) continue;
          if (field.key === "start" || field.key === "end") {
            if (!selected.has("dateRange"))
              selected.set("dateRange", dateRange);
          } else selected.set(field.key, run);
        }
        const rows = placeEntryRows(rule, selected, item);
        if (rows.length) entries.push({ rows });
      }
    }
    // Automatic omits `keep`, so its input and fingerprint stay unchanged.
    const keep = sectionKeep(resume.layout.entryLayouts, section.id);
    const sideBySide =
      linkAppearance?.arrangement === "side-by-side" &&
      entries.some(
        (entry) =>
          entry.links?.length ||
          entry.rows?.some(({ type }) => type === "links"),
      );
    // A gap matters only between two links that share a Links block; Auto,
    // Stacked, and single links omit it so their input stays unchanged.
    const gapped =
      sideBySide &&
      linkAppearance?.gapPt !== undefined &&
      entries.some(
        (entry) =>
          (entry.links?.length ?? 0) > 1 ||
          entry.rows?.some(
            (row) => row.type === "links" && row.items.length > 1,
          ),
      );
    if (entries.length || !hasEntryArrangements(resume.layout.entryLayouts))
      sections.push({
        heading,
        ...(section.kind === "languages" ? { compact: true } : {}),
        ...(keep && { keep }),
        ...(sideBySide && { linkArrangement: "side-by-side" }),
        ...(gapped && { linkGapPt: linkAppearance?.gapPt }),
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
  const rows = contactRows(contacts, resume.layout).map((row) => row.length);
  const contactAlignment = resolvedContactAlignment(resume.layout);
  const contactItemGap = resume.layout.contactItemGap;
  const contactColor = pdfColorHex(
    resume.layout.contactColor ?? "template-default",
  );
  const hasMultipleOnRow = rows.some((size) => size > 1);
  const resolved: RendererResume = {
    language: tag,
    form,
    direction: pageDirection(tag),
    settings: templateSettings(resume.layout),
    layout: {
      contactSeparator: resume.layout.contactSeparator,
      contactRows: rows,
      contactRowGap: resume.layout.contactRowGap,
      ...(contacts.length && contactColor ? { contactColor } : {}),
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
  };
  return {
    ready: unique.length === 0,
    issues: unique,
    headings,
    provenance: visible,
    destinations,
    formatted,
    packs: unique.length
      ? []
      : packsFor(
          visible.map(({ text }) => text),
          form,
        ),
    input: unique.length ? null : resolved,
    resolved,
  };
}

/** Decide whether a resume's Han forms setting can matter to its output.
 * @param document Saved workspace.
 * @param resume Saved resume from that workspace.
 * @returns {boolean} True when the resume has an explicit form, its tag implies one, or its visible text contains Han characters.
 * @example resumeUsesHanForms(document, englishResume) // false
 */
export function resumeUsesHanForms(
  document: CareerDocument,
  resume: CareerResume,
): boolean {
  return (
    hanForm(resume.language, resume.hanForms) !== null ||
    resolveResumeOutput(document, resume.id, null).provenance.some(({ text }) =>
      /\p{Script=Han}/u.test(text),
    )
  );
}

/** Han forms setting labels, including automatic resolution for a tag.
 * @param tag Stored BCP 47 tag.
 * @returns {string} What "Automatic" resolves to for the tag, for the setting's description.
 * @example automaticHanForms("ja-JP") // "Japanese"
 */
export function automaticHanForms(tag: string): string {
  return HAN_FORM_LABELS[hanForm(tag) ?? "sc"];
}
