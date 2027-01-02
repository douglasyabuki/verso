import { careerEntryLabel } from "@/components/career/career-entry-list";
import { Badge } from "@/components/ui/badge";
import { FieldDescription } from "@/components/ui/field";
import {
  projectCareerUpdate,
  savedPartScope,
} from "@/lib/career/career-update";
import { draftChanges } from "@/lib/career/draft-changes";
import { careerUpdateParts } from "@/lib/career/model";
import { pdfFilenameText } from "@/lib/career/pdf-filename";
import {
  detailRowLabel,
  linkRowLabel,
  sectionFieldLabel,
} from "@/lib/career/terminology";
import type {
  CareerDocument,
  CareerDraft,
  CareerUpdatePart,
} from "@/types-and-constants/career";
import { CURRENT_ROLE_LABEL } from "@/types-and-constants/career";
import {
  CONTACT_ALIGNMENT_LABEL,
  CONTACT_COLOR_LABEL,
  CONTACT_ITEM_GAP_LABEL,
  CREDENTIAL_CAPTIONS_LABEL,
  DATE_FORMAT_LABEL,
  NAME_ALIGNMENT_LABEL,
  PHONE_WHATSAPP_LABEL,
  SHOW_DATE_DAY_LABEL,
} from "@/types-and-constants/layout";
import { templateSettingLabels } from "@/types-and-constants/output";
import {
  sectionIconIds,
  sectionIconLabels,
} from "@/types-and-constants/section-icons";

const names: Record<string, string> = {
  ...templateSettingLabels,
  paper: "Paper",
  font: "Font",
  headerAlignment: NAME_ALIGNMENT_LABEL,
  contactAlignment: CONTACT_ALIGNMENT_LABEL,
  contactColor: CONTACT_COLOR_LABEL,
  contactItemGap: CONTACT_ITEM_GAP_LABEL,
  contactRows: "Contacts per row",
  contactRowSizes: "Custom row sizes",
  contactRowGap: "Contact row spacing",
  contactSeparator: "Contact separator",
  contactLocation: "City & country",
  phoneWhatsApp: PHONE_WHATSAPP_LABEL,
  credentialDateCaptions: CREDENTIAL_CAPTIONS_LABEL,
  dateFormat: DATE_FORMAT_LABEL,
  showDateDay: SHOW_DATE_DAY_LABEL,
  defaults: "Frozen layout defaults",
  fullName: "Full name",
  fact: "Shared value",
  wording: "Wording",
  heading: "Section heading",
  name: "Internal name",
  icon: "Section icon",
  active: "Active",
  archived: "Archived",
  label: "Link label",
  url: "Link address",
  fields: "Fields",
  achievements: "Achievements",
  links: "Links",
  pdfFilename: "PDF filename",
  appendVersionCaptureDate: "Add capture date to version downloads",
};

/** Flatten safely rendered values into labeled comparison rows, matching records by identity.
 * @param value Current saved scope or recoverable draft.
 * @param prefix Owning field label.
 * @returns Display labels mapped to text; identifiers are used for matching, never rendered as content.
 * @example comparisonRows({ name: "Example", archived: false })
 */
function comparisonRows(value: unknown, prefix = ""): Map<string, string> {
  const rows = new Map<string, string>();
  const walk = (item: unknown, key: string, label: string) => {
    if (key === "/pdfFilename")
      rows.set(`${key}\0${label}`, pdfFilenameText(item));
    else if (Array.isArray(item)) {
      if (
        item.every((span) => span && typeof span === "object" && "text" in span)
      ) {
        rows.set(
          `${key}\0${label}`,
          item
            .map(
              (span) =>
                `${span.bold ? "Bold: " : ""}${span.emphasis ? "Italic: " : ""}${String(span.text)}${span.href ? ` [${String(span.href)}]` : ""}`,
            )
            .join(""),
        );
      } else
        item.forEach((child, index) =>
          walk(
            child,
            `${key}/${child && typeof child === "object" && "id" in child ? String(child.id) : index}`,
            `${label} ${index + 1}`,
          ),
        );
    } else if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const fieldLabel =
        typeof record.key === "string"
          ? (names[record.key] ?? record.key)
          : label;
      Object.entries(record).forEach(([name, child]) => {
        if (["id", "key", "type"].includes(name)) return;
        walk(
          child,
          `${key}/${name}`,
          `${fieldLabel}${fieldLabel ? " · " : ""}${names[name] ?? name}`,
        );
      });
    } else
      rows.set(
        `${key}\0${label}`,
        item === undefined
          ? "Missing"
          : item === null
            ? "Empty"
            : typeof item === "boolean"
              ? item
                ? "Yes"
                : "No"
              : key.endsWith("/icon") &&
                  sectionIconIds.some((id) => id === item)
                ? sectionIconLabels[item as (typeof sectionIconIds)[number]]
                : String(item),
      );
  };
  walk(value, "", prefix);
  return rows;
}

export function ScopeComparison({
  current,
  draft,
}: {
  current: unknown;
  draft: unknown;
}) {
  const saved = comparisonRows(current);
  const recovered = comparisonRows(draft);
  const keys = [...new Set([...saved.keys(), ...recovered.keys()])];
  return (
    <section
      aria-label="Compare saved content and draft"
      className="flex flex-col gap-3"
    >
      <FieldDescription>
        Saved content beside the draft. Comparing never changes or removes
        either version.
      </FieldDescription>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="p-2">Field</th>
              <th className="p-2">Current saved content</th>
              <th className="p-2">Recovered / current draft</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => (
              <tr key={key} className="border-b align-top">
                <th className="p-2 font-medium">
                  {key.split("\0")[1] || "Value"}
                </th>
                <td className="p-2 break-words whitespace-pre-wrap">
                  {saved.get(key) || "Empty"}
                </td>
                <td className="p-2 break-words whitespace-pre-wrap">
                  {recovered.get(key) || "Empty"}
                  {saved.get(key) !== recovered.get(key) && (
                    <span className="ms-2 text-xs text-muted-foreground">
                      Changed
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Name one record of a Career update.
 * @param document Workspace that includes the update's new records.
 * @param scope Scope of the record.
 * @param language Current content language.
 * @returns Section and entry names as the editors show them.
 * @example updatePartName(projected, "entry/role", "en-US") // "Experience · Northwind"
 */
export function updatePartName(
  document: CareerDocument,
  scope: CareerUpdatePart["scope"],
  language: string,
): string {
  const [kind, id] = savedPartScope(scope).split("/");
  if (kind === "profile") return "Profile";
  if (kind === "summary") return "Summary";
  if (kind === "languages") return "Content languages";
  for (const section of document.sections) {
    const name = section.name || section.heading[language] || section.kind;
    if (kind === "section" && section.id === id) return name;
    const entry = section.entries.find((entry) => entry.id === id);
    if (kind === "entry" && entry)
      return `${name} · ${careerEntryLabel(entry, language)}`;
  }
  return "Unavailable record";
}

type DraftChangesProps = {
  draft: Pick<CareerDraft, "scope" | "baseline" | "values">;
  document: CareerDocument;
  language: string;
};

/** Show only edits made since the reviewed draft started.
 * @param props Draft with its starting values, and the saved workspace.
 * @returns One table, or one per record for a Career update.
 * @example <DraftChanges draft={draft} document={document} language="en-US" />
 */
export function DraftChanges({ draft, document, language }: DraftChangesProps) {
  if (!draft.scope.startsWith("career-update/"))
    return (
      <ScopeChanges draft={draft} document={document} language={language} />
    );
  const parts = careerUpdateParts(draft.values) ?? [];
  const baseline = careerUpdateParts(draft.baseline);
  const projected = projectCareerUpdate(document, parts);
  return (
    <div className="flex flex-col gap-4">
      {parts.map(({ scope, values }) => (
        <div key={scope} className="flex flex-col gap-1">
          <h4 className="text-sm font-medium wrap-anywhere">
            {updatePartName(projected, scope, language)}
          </h4>
          <ScopeChanges
            draft={{
              scope,
              values,
              baseline:
                baseline?.find((part) => part.scope === scope)?.values ?? null,
            }}
            document={projected}
            language={language}
          />
        </div>
      ))}
    </div>
  );
}

/** Tabulate the edits of one record. */
function ScopeChanges({ draft, document, language }: DraftChangesProps) {
  const [scope, id] = draft.scope.split("/");
  const sectionId =
    scope === "language-evidence"
      ? (draft.values as { sectionId?: unknown } | null)?.sectionId
      : id;
  const section = document.sections.find((section) =>
    scope === "entry"
      ? section.entries.some((entry) => entry.id === id)
      : section.id === sectionId,
  );
  const names = new Map<string, string>([[document.summary.id, "Summary"]]);
  for (const field of document.profile.fields)
    names.set(field.id, sectionFieldLabel(field.key));
  document.profile.links.forEach((link, index) =>
    names.set(link.id, linkRowLabel(link, index, link.label[language]).title),
  );
  const entryNames = new Map(
    document.sections.flatMap((owner) =>
      owner.entries.map(
        (entry) => [entry.id, careerEntryLabel(entry, language)] as const,
      ),
    ),
  );
  const evidenceOwners = new Map<string, string>();
  for (const owner of document.sections) {
    names.set(
      owner.id,
      owner.name || owner.heading[language] || "Untitled section",
    );
    for (const entry of owner.entries) {
      names.set(entry.id, entryNames.get(entry.id)!);
      for (const field of entry.fields)
        names.set(
          field.id,
          entry.ongoing && field.key === "end"
            ? CURRENT_ROLE_LABEL
            : sectionFieldLabel(field.key, owner.kind),
        );
      entry.achievements.forEach((item, index) =>
        names.set(
          item.id,
          detailRowLabel(owner.kind, item, index, item.wording[language]).title,
        ),
      );
      entry.links.forEach((link, index) =>
        names.set(
          link.id,
          linkRowLabel(link, index, link.label[language]).title,
        ),
      );
      for (const evidence of entry.evidence ?? []) {
        const name = entryNames.get(evidence.entryId);
        if (name) names.set(evidence.id, name);
        evidenceOwners.set(evidence.id, entryNames.get(entry.id)!);
      }
    }
  }
  const changes = draftChanges(draft, {
    sectionKind: section?.kind,
    language,
    reference: (id) => names.get(id),
    evidenceOwner: (id) => evidenceOwners.get(id),
  });
  return (
    <section aria-label="Draft changes" className="min-w-0">
      {changes.length ? (
        <table className="w-full table-fixed text-start text-sm">
          <thead>
            <tr className="border-b text-start">
              <th scope="col" className="p-2 text-start">
                Field
              </th>
              <th scope="col" className="p-2 text-start">
                Before
              </th>
              <th scope="col" className="p-2 text-start">
                After
              </th>
            </tr>
          </thead>
          <tbody>
            {changes.map(({ label, kind, before, after }, index) => (
              <tr key={index} className="border-b align-top last:border-b-0">
                <th
                  scope="row"
                  className="p-2 text-start font-medium wrap-anywhere"
                >
                  <span className="block">{label}</span>
                  {kind !== "Changed" && (
                    <Badge variant="secondary">{kind}</Badge>
                  )}
                </th>
                <td className="p-2 wrap-anywhere whitespace-pre-wrap">
                  {before}
                </td>
                <td className="p-2 wrap-anywhere whitespace-pre-wrap">
                  {after}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-muted-foreground">No changes to restore</p>
      )}
    </section>
  );
}
