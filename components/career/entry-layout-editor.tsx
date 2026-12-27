"use client";

import { Accessibility, Feedback } from "@dnd-kit/dom";
import {
  DragDropProvider,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  useDraggable,
  useDroppable,
} from "@dnd-kit/react";
import { cn } from "cn";
import {
  AlignCenter,
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  CircleMinus,
  CornerDownLeft,
  CornerDownRight,
  GripVertical,
  type LucideIcon,
  PenLine,
  Plus,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import {
  ChangedMark,
  LayoutChoiceGroup,
  LayoutFieldReset,
  LayoutNumberInput,
  LayoutWeightSelect,
} from "@/components/career/layout/layout-controls";
import { ColorChoicePopover } from "@/components/career/layout-color-picker";
import { OrderButtons } from "@/components/editor/order-buttons";
import { SortableItemLayout } from "@/components/editor/sortable-item-layout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { QuickActionsMenu } from "@/components/ui/quick-actions";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { credentialCaptions } from "@/lib/career/credential-captions";
import { joinDateRange } from "@/lib/career/date";
import {
  colorableFieldKeys,
  defaultEntryStyle,
  effectiveEntryRule,
  effectiveFieldColor,
  emptyLine,
  emptySectionItem,
  entryArrangements,
  type EntryBlock,
  entryBlocks,
  entryFieldKeys,
  type EntryFieldTarget,
  type EntryItem,
  type EntryKeep,
  type EntryLayoutsDraft,
  entryLayoutsDraftSchema,
  type EntryLine,
  type EntryRule,
  entryRuleError,
  type EntrySide,
  type EntryStyle,
  FIELD_COLOR_TOKENS,
  type FieldColor,
  findPlacement,
  itemKeys,
  type LinkAppearanceDraft,
  linkGapSchema,
  moveEntryField,
  moveEntryItem,
  nonemptyEntryLayouts,
  sameEntryRule,
  scopeFieldColor,
  scopeFieldWeight,
  sectionKeep,
  setFieldColor,
  setFieldWeight,
  setSectionKeep,
} from "@/lib/career/entry-layout";
import {
  contrastAgainstWhite,
  entryStyleColor,
  explicitColorDisplay,
} from "@/lib/career/layout-display";
import { sameDestination } from "@/lib/career/link-icons";
import { pageDirection } from "@/lib/career/output-text";
import { formatResumeDate } from "@/lib/career/render-input";
import {
  currentRoleLabel,
  effectiveResume,
  resolveResumeWording,
} from "@/lib/career/resumes";
import { entryPlacementLabel } from "@/lib/career/terminology";
import { wordingText } from "@/lib/career/wording";
import {
  canonicalPdfColor,
  type HexColor,
  isHexColor,
  type PdfColorRole,
} from "@/lib/output/colors";
import { focusAndReveal } from "@/lib/scroll";
import type {
  CareerDocument,
  CareerEntry,
  CareerResume,
  CareerSection,
} from "@/types-and-constants/career";
import { CREDENTIAL_CAPTIONS } from "@/types-and-constants/career";
import {
  LINK_GAP,
  LINK_GAP_LABEL,
  PAGE_BREAK_LABELS,
  PAGE_BREAKS_LABEL,
} from "@/types-and-constants/layout";
import {
  defaultSettings,
  type FontWeight,
  fontWeightDetails,
  templateSettingLabels,
} from "@/types-and-constants/output";

type Values = Record<string, string>;
type DateCaptions = Partial<Record<string, string>>;
type EntrySampleLayout = Pick<
  CareerResume["layout"],
  | PdfColorRole
  | "credentialDateCaptions"
  | "dateFormat"
  | "showDateDay"
  | "entryTitleWeight"
  | "entrySubtitleWeight"
>;

/** One field's color at both scopes, for its chip and color control. */
type ChipColor = {
  sectionName: string;
  /** The previewed entry's name; undefined offers section scope only. */
  entryName?: string;
  section?: FieldColor;
  entry?: FieldColor;
  /** What the previewed entry prints, when it is not the style color. */
  effective?: { value: FieldColor; source: "entry" | "section" };
  style: { role: PdfColorRole; label: string; hex?: HexColor };
  onSet: (scope: "section" | "entry", value: FieldColor | undefined) => void;
};
type ColorOf = (fieldKey: string, style: EntryStyle) => ChipColor | undefined;

type ChipWeight = {
  sectionName: string;
  entryName?: string;
  section?: FontWeight;
  entry?: FontWeight;
  style: FontWeight;
  onSet: (scope: "section" | "entry", value: FontWeight | undefined) => void;
};
type WeightOf = (fieldKey: string, style: EntryStyle) => ChipWeight;

const styleNames: Record<EntryStyle, string> = {
  title: "Title",
  subtitle: "Subtitle",
  secondary: "Plain",
};
const separatorNames = {
  dot: "Dot",
  bar: "Bar",
  comma: "Comma",
  space: "Space",
} as const;
const separatorGlyphs = { dot: "·", bar: "|", comma: ",", space: "␣" } as const;
const styleClasses: Record<EntryStyle, string> = {
  title: "font-semibold",
  subtitle: "font-medium text-muted-foreground",
  secondary: "",
};
/** Hover and open state of a draggable surface, as on sortable list rows:
 * the border highlights; controls inside keep their own focus rings. */
const draggableSurfaceClassName =
  "transition-[border-color,box-shadow] duration-150 hover:border-ring hover:inset-shadow-[0_0_0_1px_color-mix(in_oklab,var(--ring)_30%,transparent)] motion-reduce:transition-none";
/** Rows of the field popover's Move list, like the color popover's rows. */
const actionRowClassName =
  "flex min-h-7 w-full cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-start text-sm outline-hidden select-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-4 [&_svg]:shrink-0";
const samples: Record<CareerSection["kind"], Values> = {
  experience: {
    title: "Product Designer",
    organization: "Northwind",
    location: "Recife",
    start: "2021-04-09",
    end: "2024-07",
    details: "Redesigned the onboarding flow",
  },
  education: {
    degree: "BSc",
    institution: "Coastal University",
    location: "Salvador",
    start: "2017",
    end: "2021",
    fieldOfStudy: "Computer Science",
    details: "Research and coursework",
  },
  certifications: {
    title: "Data Analysis Foundations",
    organization: "Atlas Institute",
    issued: "2025-06-09",
    expires: "2028-06",
    score: "94/100",
    credential: "AT-4821",
    links: "Verify credential",
  },
  projects: {
    title: "Transit Planner",
    organization: "Civic Lab",
    technologies: "TypeScript",
    start: "2023",
    end: "2024",
    details: "Mapped accessible routes",
    links: "Project website",
  },
  skills: {
    title: "Data analysis",
    level: "Advanced",
    details: "Quantitative research",
  },
  languages: {
    title: "Portuguese",
    level: "Native",
    evidence: "Language certificate",
    details: "Professional writing",
  },
  custom: {
    title: "Workshop mentor",
    organization: "Community Lab",
    location: "São Paulo",
    start: "2022",
    end: "2024",
    details: "Led beginner workshops",
    links: "Program website",
  },
};

/** Resolve the previewed entry's selected text for chips and blocks. */
function illustration(
  entry: CareerEntry,
  selection: CareerResume["selection"][number] | undefined,
  resume: CareerResume,
): Values {
  const chosen = (ids: string[] | undefined, id: string) =>
    !selection || ids?.includes(id);
  const links = entry.links.filter(
    (item) => chosen(selection?.linkIds, item.id) && item.url,
  );
  const values: Values = Object.fromEntries(
    entry.fields
      .filter(
        (field) =>
          chosen(selection?.fieldIds, field.id) &&
          (field.type !== "url" ||
            !links.some((link) => sameDestination(link.url, field.fact))),
      )
      .map((field) => [
        field.key,
        field.type === "text"
          ? wordingText(
              resolveResumeWording(resume, field.id, field.wording),
            ).trim()
          : field.fact,
      ]),
  );
  return {
    ...values,
    details: entry.achievements
      .filter((item) => chosen(selection?.achievementIds, item.id))
      .map((item) =>
        wordingText(resolveResumeWording(resume, item.id, item.wording)),
      )
      .filter(Boolean)
      .join(" · "),
    evidence: entry.evidence?.some((item) =>
      chosen(selection?.evidenceIds, item.id),
    )
      ? "Attached tests and certificates"
      : "",
    links: links
      .map(
        (item) =>
          wordingText(resolveResumeWording(resume, item.id, item.label)) ||
          item.url,
      )
      .join(" · "),
  };
}

/** Apply the viewing resume's draft date settings to the arrangement sample. */
function formatSampleDates(
  values: Values,
  kind: CareerSection["kind"],
  resume: CareerResume,
  layout: EntrySampleLayout,
  ongoing: boolean,
): { values: Values; captions: DateCaptions } {
  const formatted = { ...values };
  const captions: DateCaptions = {};
  for (const key of ["start", "end", "issued", "expires"])
    formatted[key] = formatResumeDate(values[key] ?? "", layout);
  if (ongoing)
    formatted.end = Object.hasOwn(values, "end")
      ? currentRoleLabel(resume)
      : "";
  formatted.dateRange = joinDateRange(formatted.start, formatted.end);
  if (kind === "certifications" && layout.credentialDateCaptions === "on") {
    const defaults = credentialCaptions(resume.language);
    for (const [index, key] of ["issued", "expires"].entries()) {
      if (!formatted[key]) continue;
      const id = CREDENTIAL_CAPTIONS[index];
      const caption = wordingText(
        resolveResumeWording(resume, id, { [resume.language]: defaults[id] }),
      ).trim();
      if (caption) captions[key] = caption;
    }
  }
  return { values: formatted, captions };
}

const accessibility = Accessibility.configure({
  screenReaderInstructions: {
    draggable:
      "Press Space or Enter to pick up, use the arrow keys to move, and press Space or Enter to drop, or Escape to cancel. Each field's menu and each line's Move up and Move down buttons are also available.",
  },
  announcements: {
    dragstart: ({ operation: { source } }: DragStartEvent) =>
      source ? `Picked up ${source.data.label}.` : undefined,
    dragend: ({ canceled }: DragEndEvent) =>
      canceled ? "Move canceled." : undefined,
  },
});

type Drag =
  | { type: "field"; fieldKey: string; label: string }
  | { type: "item"; itemId: string; label: string };
type Drop =
  { type: "field"; target: EntryFieldTarget } | { type: "item"; index: number };

/** Edit how entries in one section print, as lines with two sides.
 * @param props Draft entry arrangements, their owners, and draft appearance for samples and field colors.
 * @returns Section and preview pickers, Standard and suggested arrangements, and the line canvas with per-field colors.
 * @example <EntryArrangementFields document={document} resume={resume} value={draft.entryLayouts} layout={draft} onChange={set} />
 */
export function EntryArrangementFields({
  document,
  resume,
  value,
  layout,
  onChange,
  onDraggingChange,
  focusSectionId,
}: {
  document: CareerDocument;
  resume: CareerResume;
  /** Section to show for a page-break setting changed outside this editor. */
  focusSectionId?: string;
  value: unknown;
  layout: EntrySampleLayout;
  onChange: (value: EntryLayoutsDraft | undefined) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const id = useId();
  // Draft parsing keeps every arrangement editable while a link gap is unfinished.
  const parsed = entryLayoutsDraftSchema.optional().safeParse(value);
  const layouts: EntryLayoutsDraft = parsed.data ?? {
    version: 1,
    sections: [],
    entries: [],
  };
  const effective = effectiveResume(document, resume);
  const [sectionId, setSectionId] = useState("");
  const [shownSectionId, setShownSectionId] = useState<string>();
  if (shownSectionId !== focusSectionId) {
    setShownSectionId(focusSectionId);
    if (focusSectionId) setSectionId(focusSectionId);
  }
  const [previewIds, setPreviewIds] = useState<Record<string, string>>({});
  // The last custom arrangement per scope, so Custom can bring it back after
  // a preset replaces it. Kept only while this editor stays mounted.
  const [customs, setCustoms] = useState<Record<string, EntryItem[]>>({});
  const sections = document.sections;
  const configOf = (section: CareerSection) =>
    effective.selection.find((item) => item.sectionId === section.id);
  const section =
    sections.find((item) => item.id === sectionId) ??
    sections.find((item) => configOf(item)?.entryIds.length) ??
    sections[0];
  if (!section)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No sections yet</EmptyTitle>
          <EmptyDescription>
            Add a section in Career details to arrange its entries.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  if (!parsed.success)
    return (
      <p role="alert" className="text-sm text-destructive">
        The recovered entry arrangements have an invalid format. Load a valid
        preset or cancel this draft.
      </p>
    );
  const config = configOf(section);
  const included = (entry: CareerEntry) =>
    !!config?.entryIds.includes(entry.id);
  const preview =
    section.entries.find((entry) => entry.id === previewIds[section.id]) ??
    section.entries.find(included) ??
    section.entries[0];
  const separate =
    !!preview &&
    layouts.entries.some(
      (item) => item.sectionId === section.id && item.entryId === preview.id,
    );
  const sectionItem = layouts.sections.find(
    (item) => item.sectionId === section.id,
  );
  const rule = effectiveEntryRule(
    layouts,
    section.id,
    separate ? preview?.id : undefined,
  );
  const { standard, choices } = entryArrangements(section.kind);
  const items = rule === "standard" ? standard : rule;
  const { values, captions } = formatSampleDates(
    preview
      ? illustration(preview, included(preview) ? config : undefined, resume)
      : samples[section.kind],
    section.kind,
    resume,
    layout,
    !!preview?.ongoing,
  );
  const scoped = section.entries.filter(
    (entry) => included(entry) && (!separate || entry.id === preview?.id),
  );
  const selectedFields = new Set(
    entryFieldKeys(section.kind).filter((key) =>
      scoped.some((entry) =>
        entry.fields.some(
          (field) =>
            (field.key === key ||
              (key === "dateRange" &&
                (field.key === "start" || field.key === "end"))) &&
            config?.fieldIds.includes(field.id),
        ),
      ),
    ),
  );
  const rtl = pageDirection(resume.language) === "rtl";
  const sideName = (side: EntrySide) =>
    (side === "start") !== rtl ? "left" : "right";
  const label = (key: string) => entryPlacementLabel(key, section.kind);
  const arrangementName = (candidate: EntryRule) =>
    candidate === "standard"
      ? "Standard"
      : (choices.find((choice) => sameEntryRule(choice.rule, candidate))
          ?.label ?? "Custom");
  const emit = (next: EntryLayoutsDraft) =>
    onChange(nonemptyEntryLayouts(next));
  const writeSection = (updated: EntryLayoutsDraft["sections"][number]) =>
    emit({
      ...layouts,
      sections: emptySectionItem(updated)
        ? layouts.sections.filter((item) => item !== sectionItem)
        : sectionItem
          ? layouts.sections.map((item) =>
              item === sectionItem ? updated : item,
            )
          : [...layouts.sections, updated],
    });
  const sectionRecord = {
    sectionId: section.id,
    rule: "standard" as const,
    defaults: "standard" as const,
    ...sectionItem,
  };
  /** Change one link setting of this section; the others, including a gap kept while Stacked, are retained. */
  const writeLinkAppearance = (change: LinkAppearanceDraft) => {
    const { linkAppearance, ...item } = sectionRecord;
    const { icons, arrangement, gapPt } = { ...linkAppearance, ...change };
    writeSection({
      ...item,
      ...((icons || arrangement || gapPt !== undefined) && {
        linkAppearance: {
          ...(icons && { icons }),
          ...(arrangement && { arrangement }),
          ...(gapPt !== undefined && { gapPt }),
        },
      }),
    });
  };
  const write = (next: EntryRule) => {
    if (separate && preview) {
      emit({
        ...layouts,
        entries: layouts.entries.map((item) =>
          item.sectionId === section.id && item.entryId === preview.id
            ? { ...item, rule: next }
            : item,
        ),
      });
      return;
    }
    writeSection({ ...sectionRecord, rule: next });
  };
  const setItems = (next: EntryItem[]) => {
    if (next === items) return;
    write(sameEntryRule(next, standard) ? "standard" : next);
  };
  const pressed =
    rule === "standard"
      ? "standard"
      : choices.find((choice) => sameEntryRule(choice.rule, rule))?.id;
  const scopeKey = `${section.id}/${separate ? preview?.id : ""}`;
  const remembered = customs[scopeKey];
  const chooseArrangement = (choice: string | undefined) => {
    if (!choice || choice === (pressed ?? "custom")) return;
    if (choice === "custom") {
      if (remembered) write(structuredClone(remembered));
      return;
    }
    if (!pressed && rule !== "standard")
      setCustoms({ ...customs, [scopeKey]: rule });
    if (choice === "standard") write("standard");
    else {
      const found = choices.find((item) => item.id === choice);
      if (found) write(structuredClone(found.rule));
    }
  };
  const error = entryRuleError(section.kind, rule);
  const sectionName = (item: CareerSection) =>
    `${item.name || item.kind}${item.archived ? " (Archived)" : configOf(item) ? "" : " (Excluded)"}`;
  const entryName = (entry: CareerEntry) =>
    `${entry.name || "Untitled entry"}${included(entry) ? "" : " (Excluded)"}${
      layouts.entries.some(
        (item) => item.sectionId === section.id && item.entryId === entry.id,
      )
        ? " · Arranged separately"
        : ""
    }${
      layouts.entryColors?.some(
        (item) => item.sectionId === section.id && item.entryId === entry.id,
      )
        ? " · Custom colors"
        : ""
    }${
      layouts.entryWeights?.some(
        (item) => item.sectionId === section.id && item.entryId === entry.id,
      )
        ? " · Custom weights"
        : ""
    }`;
  const colorable = new Set(colorableFieldKeys(section.kind));
  const colorOf: ColorOf = (fieldKey, style) =>
    colorable.has(fieldKey)
      ? {
          sectionName: section.name || section.kind,
          entryName: preview ? preview.name || "this entry" : undefined,
          section: scopeFieldColor(
            layouts,
            { sectionId: section.id },
            fieldKey,
          ),
          entry: preview
            ? scopeFieldColor(
                layouts,
                { sectionId: section.id, entryId: preview.id },
                fieldKey,
              )
            : undefined,
          effective: effectiveFieldColor(
            layouts,
            section.id,
            preview?.id,
            fieldKey,
          ),
          style: entryStyleColor(layout, style),
          onSet: (scope, next) =>
            onChange(
              setFieldColor(
                layouts,
                scope === "entry" && preview
                  ? { sectionId: section.id, entryId: preview.id }
                  : { sectionId: section.id },
                fieldKey,
                next,
              ),
            ),
        }
      : undefined;
  const weightOf: WeightOf = (fieldKey, style) => {
    let styleWeight: FontWeight = "regular";
    if (style === "title") {
      styleWeight =
        rule === "standard" && section.kind === "languages"
          ? "bold"
          : layout.entryTitleWeight;
    } else if (style === "subtitle") styleWeight = layout.entrySubtitleWeight;
    return {
      sectionName: section.name || section.kind,
      entryName: preview ? preview.name || "this entry" : undefined,
      section: scopeFieldWeight(layouts, { sectionId: section.id }, fieldKey),
      entry: preview
        ? scopeFieldWeight(
            layouts,
            { sectionId: section.id, entryId: preview.id },
            fieldKey,
          )
        : undefined,
      style: Object.hasOwn(fontWeightDetails, styleWeight)
        ? styleWeight
        : style === "title"
          ? defaultSettings.entryTitleWeight
          : defaultSettings.entrySubtitleWeight,
      onSet: (scope, next) =>
        onChange(
          setFieldWeight(
            layouts,
            {
              sectionId: section.id,
              ...(scope === "entry" && preview && { entryId: preview.id }),
            },
            fieldKey,
            next,
          ),
        ),
    };
  };
  // Fields with an override keep a chip even when they are off every line.
  const overridden = new Set(
    entryFieldKeys(section.kind).filter(
      (fieldKey) =>
        scopeFieldColor(layouts, { sectionId: section.id }, fieldKey) ||
        scopeFieldWeight(layouts, { sectionId: section.id }, fieldKey) ||
        (preview &&
          (scopeFieldColor(
            layouts,
            { sectionId: section.id, entryId: preview.id },
            fieldKey,
          ) ||
            scopeFieldWeight(
              layouts,
              { sectionId: section.id, entryId: preview.id },
              fieldKey,
            ))),
    ),
  );
  return (
    <FieldGroup className="gap-5">
      <div className="grid min-w-0 gap-4 @lg:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-section`}>Section</FieldLabel>
          <Select
            items={sections.map((item) => ({
              value: item.id,
              label: sectionName(item),
            }))}
            value={section.id}
            onValueChange={(next) => next && setSectionId(next)}
          >
            <SelectTrigger id={`${id}-section`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {sections.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {sectionName(item)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-preview`}>Preview with</FieldLabel>
          {preview ? (
            <Select
              items={section.entries.map((entry) => ({
                value: entry.id,
                label: entryName(entry),
              }))}
              value={preview.id}
              onValueChange={(next) =>
                next && setPreviewIds({ ...previewIds, [section.id]: next })
              }
            >
              <SelectTrigger id={`${id}-preview`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {section.entries.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entryName(entry)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : (
            <FieldDescription id={`${id}-preview`}>
              Sample content. Add entries in Career details to preview your own.
            </FieldDescription>
          )}
        </Field>
      </div>
      <PageBreaksField
        id={`${id}-page-breaks`}
        previewField={`pageBreaks/${section.id}`}
        value={sectionKeep(layouts, section.id)}
        defaultValue={sectionKeep(layouts, section.id, true)}
        onChange={(keep) => onChange(setSectionKeep(layouts, section.id, keep))}
      />
      {/* Link settings appear where links can print: entries with links,
          the sample entry while the section is empty, or stored settings
          that still need a reset. */}
      {(section.entries.some((entry) => entry.links.length) ||
        (!section.entries.length && !!samples[section.kind].links) ||
        !!sectionItem?.linkAppearance ||
        !!sectionItem?.defaultLinkAppearance) && (
        <LinkAppearanceFields
          id={`${id}-links`}
          value={sectionItem?.linkAppearance}
          defaults={sectionItem?.defaultLinkAppearance}
          onChange={writeLinkAppearance}
        />
      )}
      {/* Sets what the arrangement below applies to; the settings above are section-wide. */}
      {preview && (
        <Field>
          <FieldLabel htmlFor={`${id}-separate`}>
            <Checkbox
              id={`${id}-separate`}
              checked={separate}
              aria-describedby={`${id}-separate-description`}
              onCheckedChange={(checked) => {
                if (checked)
                  emit({
                    ...layouts,
                    entries: [
                      ...layouts.entries,
                      {
                        sectionId: section.id,
                        entryId: preview.id,
                        rule: structuredClone(
                          effectiveEntryRule(layouts, section.id),
                        ),
                      },
                    ],
                  });
                else
                  emit({
                    ...layouts,
                    entries: layouts.entries.filter(
                      (item) =>
                        item.sectionId !== section.id ||
                        item.entryId !== preview.id,
                    ),
                  });
              }}
            />
            Arrange this entry separately
          </FieldLabel>
          <FieldDescription id={`${id}-separate-description`}>
            {separate
              ? `Only ${preview.name || "this entry"} uses this arrangement. Clear to follow the section’s arrangement.`
              : `This arrangement applies to every entry in ${section.name || section.kind}. Select to arrange only ${preview.name || "this entry"} differently.`}
          </FieldDescription>
        </Field>
      )}
      <Field data-preview-field={`arrangements/${section.id}`} tabIndex={-1}>
        <FieldLabel htmlFor={`${id}-arrangement`}>Arrangement</FieldLabel>
        <ToggleGroup
          multiple={false}
          id={`${id}-arrangement`}
          aria-label="Arrangement"
          aria-describedby={`${id}-arrangement-description`}
          variant="outline"
          size="sm"
          className="max-w-full flex-wrap"
          value={[pressed ?? "custom"]}
          onValueChange={(next) => chooseArrangement(next[0])}
        >
          <ToggleGroupItem value="standard" aria-label="Arrangement: Standard">
            Standard
          </ToggleGroupItem>
          {choices.map((choice) => (
            <ToggleGroupItem
              key={choice.id}
              value={choice.id}
              aria-label={`Arrangement: ${choice.label}`}
            >
              {choice.label}
            </ToggleGroupItem>
          ))}
          <ToggleGroupItem
            value="custom"
            aria-label="Arrangement: Custom"
            disabled={!!pressed && !remembered}
          >
            <PenLine aria-hidden="true" data-icon="inline-start" />
            Custom
          </ToggleGroupItem>
        </ToggleGroup>
        <FieldDescription id={`${id}-arrangement-description`}>
          {pressed
            ? `${arrangementName(rule)} preset. Drag fields between lines and sides, or open a field, to make it Custom.`
            : "Custom arrangement. If you choose a preset, Custom brings this one back while you stay on this page."}{" "}
          {separate
            ? `Section arrangement: ${arrangementName(sectionItem?.rule ?? "standard")}.`
            : `Default: ${arrangementName(sectionItem?.defaults ?? "standard")}.`}
        </FieldDescription>
      </Field>
      {preview && !included(preview) && (
        <FieldDescription>
          This entry is excluded from the resume. The arrangement still applies
          if you include it.
        </FieldDescription>
      )}
      <LineCanvas
        key={`${section.id}/${separate ? preview?.id : ""}`}
        kind={section.kind}
        items={items}
        values={values}
        captions={captions}
        selectedFields={selectedFields}
        overridden={overridden}
        colorOf={colorOf}
        weightOf={weightOf}
        rtl={rtl}
        sideName={sideName}
        label={label}
        onChange={setItems}
        onDraggingChange={onDraggingChange}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FieldGroup>
  );
}

const pageBreakDescriptions = {
  automatic: "Pages break wherever the text reaches the bottom margin.",
  entries:
    "An entry that would be split starts on the next page, and the first entry takes the section heading with it. Pages can still break between entries.",
  section: "If this section would be split, it starts on the next page.",
} as const;

/** Section-wide page-break protection, independent of separately arranged entries. */
function PageBreaksField({
  id,
  previewField,
  value,
  defaultValue,
  onChange,
}: {
  id: string;
  previewField: string;
  value: EntryKeep | undefined;
  defaultValue: EntryKeep | undefined;
  onChange: (value: EntryKeep | undefined) => void;
}) {
  const choice = value ?? "automatic";
  return (
    <Field data-preview-field={previewField} tabIndex={-1}>
      <FieldLabel htmlFor={id}>{PAGE_BREAKS_LABEL}</FieldLabel>
      <ToggleGroup
        multiple={false}
        id={id}
        aria-label={PAGE_BREAKS_LABEL}
        aria-describedby={`${id}-description`}
        variant="outline"
        size="sm"
        className="max-w-full flex-wrap"
        value={[choice]}
        onValueChange={([next]) => {
          if (!next || next === choice) return;
          onChange(next === "automatic" ? undefined : (next as EntryKeep));
        }}
      >
        {(["automatic", "entries", "section"] as const).map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            aria-label={`${PAGE_BREAKS_LABEL}: ${PAGE_BREAK_LABELS[option]}`}
          >
            {PAGE_BREAK_LABELS[option]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldDescription id={`${id}-description`}>
        {pageBreakDescriptions[choice]}
        {choice !== "automatic" &&
          " Anything taller than a page still breaks, and the PDF preview names it."}{" "}
        Default: {PAGE_BREAK_LABELS[defaultValue ?? "automatic"]}.
      </FieldDescription>
    </Field>
  );
}

/** Section-wide Links block settings: icons, arrangement, and the gap between side-by-side links. */
function LinkAppearanceFields({
  id,
  value,
  defaults,
  onChange,
}: {
  id: string;
  value?: LinkAppearanceDraft;
  defaults?: LinkAppearanceDraft;
  onChange: (change: LinkAppearanceDraft) => void;
}) {
  const icons = value?.icons;
  const arrangement = value?.arrangement;
  const gap = value?.gapPt;
  const arrangementName = (option?: string) =>
    option === "side-by-side" ? "Side by side" : "Stacked";
  const gapName = (option: unknown) =>
    option === undefined ? "Auto" : `${String(option)} pt`;
  const gapLabel = LINK_GAP_LABEL.replace(/\s*\(pt\)$/, "");
  const gapError =
    gap === undefined ? undefined : linkGapSchema.safeParse(gap).error;
  const stacked = arrangement !== "side-by-side";
  const describedBy = [
    `${id}-gap-description`,
    gapError ? `${id}-gap-error` : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <FieldGroup className="grid min-w-0 gap-4 @lg:grid-cols-2">
      <Field orientation="horizontal" className="@lg:col-span-2">
        <FieldContent>
          <div className="flex min-h-6 items-center gap-1.5">
            <FieldLabel htmlFor={`${id}-icons`}>Link icons</FieldLabel>
            {icons !== defaults?.icons && (
              <>
                <ChangedMark />
                <LayoutFieldReset
                  label="Link icons"
                  defaultText={defaults?.icons ? "On" : "Off"}
                  onReset={() => onChange({ icons: defaults?.icons })}
                />
              </>
            )}
          </div>
        </FieldContent>
        <Switch
          id={`${id}-icons`}
          checked={icons === "on"}
          onCheckedChange={(checked) =>
            onChange({ icons: checked ? "on" : undefined })
          }
        />
      </Field>
      <Field>
        <div className="flex min-h-6 items-center gap-1.5">
          <FieldLabel htmlFor={`${id}-arrangement`}>
            Link arrangement
          </FieldLabel>
          {arrangement !== defaults?.arrangement && (
            <>
              <ChangedMark />
              <LayoutFieldReset
                label="Link arrangement"
                defaultText={arrangementName(defaults?.arrangement)}
                onReset={() => onChange({ arrangement: defaults?.arrangement })}
              />
            </>
          )}
        </div>
        <LayoutChoiceGroup
          id={`${id}-arrangement`}
          settingKey="linkArrangement"
          label="Link arrangement"
          options={["stacked", "side-by-side"]}
          name={arrangementName}
          value={arrangement ?? "stacked"}
          onChange={(next) =>
            onChange({
              arrangement: next === "side-by-side" ? next : undefined,
            })
          }
        />
      </Field>
      <Field data-invalid={!!gapError} data-disabled={stacked || undefined}>
        <div className="flex min-h-6 items-center gap-1.5">
          <FieldLabel htmlFor={`${id}-gap`}>
            {gapLabel}
            <span className="sr-only"> (pt)</span>
          </FieldLabel>
          {gap !== defaults?.gapPt && (
            <>
              <ChangedMark />
              {/* Reset stays available while Stacked so an invalid gap can be cleared. */}
              <LayoutFieldReset
                label={gapLabel}
                defaultText={gapName(defaults?.gapPt)}
                onReset={() => onChange({ gapPt: defaults?.gapPt })}
              />
            </>
          )}
        </div>
        <LayoutNumberInput
          id={`${id}-gap`}
          label={gapLabel}
          unit="pt"
          value={gap ?? "template-default"}
          control={LINK_GAP}
          automatic="One space"
          placeholder="Auto"
          starting={LINK_GAP.starting}
          disabled={stacked}
          invalid={!!gapError}
          describedBy={describedBy}
          onChange={(next) =>
            onChange({
              gapPt:
                next === "template-default"
                  ? undefined
                  : (next as number | string),
            })
          }
        />
        <FieldDescription id={`${id}-gap-description`}>
          {stacked
            ? "Applies when links are side by side; the value is kept while Stacked."
            : `Auto uses one space at the body text size. ${LINK_GAP.min}–${LINK_GAP.max} pt.`}
        </FieldDescription>
        {gapError && (
          <FieldError id={`${id}-gap-error`}>
            {gapError.issues[0]?.message}
          </FieldError>
        )}
      </Field>
    </FieldGroup>
  );
}

function FieldDropZone({
  id,
  target,
  className,
  children,
}: {
  id: string;
  target: EntryFieldTarget;
  className?: string;
  children?: ReactNode;
}) {
  const { ref, isDropTarget } = useDroppable({
    id,
    accept: "field",
    data: { drop: { type: "field", target } satisfies Drop },
  });
  return (
    <div
      ref={ref}
      className={cn(
        "min-w-0 rounded-md",
        isDropTarget && "bg-accent ring-2 ring-primary",
        className,
      )}
    >
      {children}
    </div>
  );
}

function ItemDropZone({ index }: { index: number }) {
  const { ref, isDropTarget } = useDroppable({
    id: `item-gap/${index}`,
    accept: "item",
    data: { drop: { type: "item", index } satisfies Drop },
  });
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={cn("h-1.5 rounded-full", isDropTarget && "bg-primary")}
    />
  );
}

function DragHandle({
  drag,
  focusKey,
  children,
}: {
  drag: Drag;
  focusKey: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  const { ref, handleRef, isDragging } = useDraggable({
    id: `${drag.type}/${drag.type === "field" ? drag.fieldKey : drag.itemId}`,
    type: drag.type,
    data: { drag, label: drag.label },
  });
  return (
    <div ref={ref} className={cn("min-w-0", isDragging && "opacity-40")}>
      {children(
        <Button
          ref={handleRef}
          variant="ghost"
          size={drag.type === "field" ? "icon-xs" : "icon-sm"}
          className="cursor-grab touch-none text-muted-foreground"
          aria-label={`Drag ${drag.label}`}
          data-entry-focus={focusKey}
        >
          <GripVertical aria-hidden="true" />
        </Button>,
      )}
    </div>
  );
}

function LineCanvas({
  kind,
  items,
  values,
  captions,
  selectedFields,
  overridden,
  colorOf,
  weightOf,
  rtl,
  sideName,
  label,
  onChange,
  onDraggingChange,
}: {
  kind: CareerSection["kind"];
  items: EntryItem[];
  values: Values;
  captions: DateCaptions;
  selectedFields: Set<string>;
  overridden: Set<string>;
  colorOf: ColorOf;
  weightOf: WeightOf;
  rtl: boolean;
  sideName: (side: EntrySide) => "left" | "right";
  label: (key: string) => string;
  onChange: (items: EntryItem[]) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const started = useRef<EntryItem[] | null>(null);
  const [announcement, announce] = useState("");
  useEffect(
    () => () => {
      if (started.current) {
        started.current = null;
        onDraggingChange?.(false);
      }
    },
    [onDraggingChange],
  );
  const lines = items.filter((item) => item.type === "line");
  const lineNumber = (lineId: string) =>
    lines.findIndex((line) => line.id === lineId) + 1;
  const placed = new Set(items.flatMap(itemKeys));
  const tray = entryFieldKeys(kind).filter(
    (key) =>
      (selectedFields.has(key) || overridden.has(key)) && !placed.has(key),
  );
  const missingBlocks = entryBlocks(kind).filter(
    (block) => !placed.has(block) && values[block],
  );
  const focus = (key: string) =>
    requestAnimationFrame(() => {
      const control = root.current?.querySelector<HTMLElement>(
        `[data-entry-focus="${CSS.escape(key)}"]`,
      );
      if (control) focusAndReveal(control, "nearest");
    });
  const moveField = (fieldKey: string, target: EntryFieldTarget) => {
    const next = moveEntryField(items, fieldKey, target);
    if (next === items) return;
    onChange(next);
    const at = findPlacement(next, fieldKey);
    announce(
      at
        ? `${label(fieldKey)} moved to line ${next.filter((item) => item.type === "line").indexOf(at.line) + 1}, ${sideName(at.side)} side.`
        : `${label(fieldKey)} is no longer on a line. It prints on its own line after yours.`,
    );
    focus(`chip/${fieldKey}`);
  };
  const moveItem = (itemId: string, index: number, name: string) => {
    const next = moveEntryItem(items, itemId, index);
    if (next === items) return;
    onChange(next);
    announce(`${name} moved to position ${index + 1} of ${next.length}.`);
    focus(`item/${itemId}`);
  };
  const addLine = () => {
    if (items.length >= 60) return;
    const line = emptyLine(crypto.randomUUID());
    onChange([...items, line]);
    announce(`Line ${lines.length + 1} added.`);
  };
  const changeLine = (line: EntryLine) =>
    onChange(items.map((item) => (item.id === line.id ? line : item)));
  const lineName = (line: EntryLine) => `Line ${lineNumber(line.id)}`;
  const chip = (fieldKey: string) => (
    <PlacementChip
      key={fieldKey}
      fieldKey={fieldKey}
      items={items}
      lines={lines}
      value={values[fieldKey]}
      caption={captions[fieldKey]}
      selected={selectedFields.has(fieldKey)}
      colorOf={colorOf}
      weightOf={weightOf}
      label={label}
      sideName={sideName}
      lineNumber={lineNumber}
      onMove={(target) => moveField(fieldKey, target)}
      onStyle={(style) => {
        const at = findPlacement(items, fieldKey);
        if (!at) return;
        const line = structuredClone(at.line);
        line[at.side][at.index].style = style;
        changeLine(line);
      }}
    />
  );
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-2">
      <DragDropProvider
        plugins={(defaults) =>
          defaults.map((plugin) =>
            plugin === Accessibility
              ? accessibility
              : plugin === Feedback
                ? Feedback.configure({ dropAnimation: null })
                : plugin,
          )
        }
        onBeforeDragStart={(event) => {
          if (
            event.operation.source?.handle?.closest(
              "fieldset:disabled, [inert]",
            )
          )
            event.preventDefault();
        }}
        onDragStart={() => {
          started.current = items;
          onDraggingChange?.(true);
        }}
        onDragEnd={({ canceled, operation }) => {
          const original = started.current;
          started.current = null;
          onDraggingChange?.(false);
          const drag = operation.source?.data.drag as Drag | undefined;
          const drop = operation.target?.data.drop as Drop | undefined;
          if (canceled || original !== items || !drag || !drop) return;
          // Let dnd-kit finish before the drop re-renders its sources.
          queueMicrotask(() => {
            if (drag.type === "field" && drop.type === "field")
              moveField(
                drag.fieldKey,
                drop.target.type === "new-line"
                  ? { ...drop.target, lineId: crypto.randomUUID() }
                  : drop.target,
              );
            else if (drag.type === "item" && drop.type === "item") {
              const from = items.findIndex(({ id }) => id === drag.itemId);
              moveItem(
                drag.itemId,
                drop.index > from ? drop.index - 1 : drop.index,
                drag.label,
              );
            }
          });
        }}
      >
        <div
          dir={rtl ? "rtl" : "ltr"}
          className="flex min-w-0 flex-col rounded-lg border bg-muted/40 p-1.5"
          aria-label="Entry lines"
          role="list"
        >
          {items.map((item, index) => {
            const name =
              item.type === "block" ? label(item.block) : lineName(item);
            return (
              <div key={item.id} role="listitem" className="min-w-0">
                <ItemDropZone index={index} />
                <DragHandle
                  drag={{ type: "item", itemId: item.id, label: name }}
                  focusKey={`item/${item.id}`}
                >
                  {(handle) => (
                    <div
                      className={cn(
                        "min-w-0 rounded-md border bg-background py-1.5 shadow-xs",
                        draggableSurfaceClassName,
                      )}
                    >
                      <SortableItemLayout
                        dragHandle={handle}
                        contentClassName="gap-1"
                      >
                        <div className="flex min-w-0 flex-wrap items-start gap-1">
                          {item.type === "block" ? (
                            <BlockRow
                              block={item.block}
                              name={name}
                              value={values[item.block]}
                            />
                          ) : (
                            <LineRow
                              line={item}
                              name={name}
                              sideName={sideName}
                              chip={chip}
                              onSeparator={(separator) =>
                                changeLine({ ...item, separator })
                              }
                            />
                          )}
                          <div className="ms-auto flex h-7 shrink-0 items-center gap-1">
                            <OrderButtons
                              label={name}
                              first={index === 0}
                              last={index === items.length - 1}
                              onMove={(offset) =>
                                moveItem(item.id, index + offset, name)
                              }
                            />
                            {item.type === "line" && (
                              <QuickActionsMenu
                                actions={[
                                  item.centered
                                    ? {
                                        key: "align",
                                        label: `Align to the ${sideName("start")}`,
                                        icon: AlignLeft,
                                        onSelect: () => {
                                          const line = { ...item };
                                          delete line.centered;
                                          changeLine(line);
                                        },
                                      }
                                    : {
                                        key: "center",
                                        label: "Center line",
                                        icon: AlignCenter,
                                        disabled: item.end.length > 0,
                                        hint: `Available when the ${sideName("end")} side is empty.`,
                                        onSelect: () =>
                                          changeLine({
                                            ...item,
                                            centered: true,
                                          }),
                                      },
                                  {
                                    key: "remove",
                                    label: "Remove line",
                                    icon: Trash2,
                                    destructive: true,
                                    onSelect: () => {
                                      onChange(
                                        items.filter(
                                          ({ id }) => id !== item.id,
                                        ),
                                      );
                                      announce(
                                        `${name} removed. Its fields print on their own lines after yours.`,
                                      );
                                    },
                                  },
                                ]}
                                trigger={
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`Actions for ${name}`}
                                  />
                                }
                              />
                            )}
                          </div>
                        </div>
                      </SortableItemLayout>
                    </div>
                  )}
                </DragHandle>
              </div>
            );
          })}
          <ItemDropZone index={items.length} />
          <FieldDropZone
            id="new-line"
            target={{ type: "new-line", lineId: "new-line" }}
          >
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-muted-foreground"
              disabled={items.length >= 60}
              onClick={addLine}
            >
              <Plus aria-hidden="true" data-icon="inline-start" />
              Add line
            </Button>
          </FieldDropZone>
        </div>
        <FieldDropZone
          id="tray"
          target={{ type: "tray" }}
          className="flex flex-col gap-1.5 rounded-lg border border-dashed p-2"
        >
          <p className="text-xs font-medium">Not on a line</p>
          {tray.length || missingBlocks.length ? (
            <>
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {tray.map(chip)}
                {missingBlocks.map((block) => (
                  <Button
                    key={block}
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      onChange([
                        ...items,
                        { id: crypto.randomUUID(), type: "block", block },
                      ])
                    }
                  >
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    {label(block)}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                These print on their own lines after yours. Drag one onto a line
                or open it to place it.
              </p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Every selected field is on a line. Drag a field here to take it
              off its line.
            </p>
          )}
        </FieldDropZone>
        <DragOverlay dropAnimation={null}>
          {(source) => (
            <div className="rounded-md border bg-popover px-2 py-1 text-sm shadow">
              {String(source.data.label)}
            </div>
          )}
        </DragOverlay>
      </DragDropProvider>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

function BlockRow({
  block,
  name,
  value,
}: {
  block: EntryBlock;
  name: string;
  value: string | undefined;
}) {
  return (
    <div className="flex min-h-7 min-w-0 flex-1 flex-col justify-center">
      <span className="text-xs font-medium">{name}</span>
      <span
        className={cn(
          "line-clamp-1 text-xs text-muted-foreground",
          block === "links" && value && "underline",
        )}
      >
        {value
          ? `${block === "details" ? "• " : ""}${value}`
          : "Nothing selected"}
      </span>
    </div>
  );
}

function LineRow({
  line,
  name,
  sideName,
  chip,
  onSeparator,
}: {
  line: EntryLine;
  name: string;
  sideName: (side: EntrySide) => "left" | "right";
  chip: (fieldKey: string) => ReactNode;
  onSeparator: (separator: EntryLine["separator"]) => void;
}) {
  const side = (which: EntrySide) => {
    const slots = line[which];
    return (
      <FieldDropZone
        id={`${line.id}/${which}`}
        target={{ type: "line", lineId: line.id, side: which }}
        className={cn(
          "flex min-h-8 min-w-0 flex-wrap content-start items-center gap-x-0.5 gap-y-1 p-0.5",
          which === "end" && "justify-end",
          line.centered && "col-span-2 justify-center",
        )}
      >
        {slots.map(({ fieldKey }, index) => (
          <span key={fieldKey} className="flex min-w-0 items-center">
            {index > 0 && (
              <SeparatorButton line={line} name={name} onChange={onSeparator} />
            )}
            {chip(fieldKey)}
          </span>
        ))}
        {!slots.length && (
          <span className="px-1 text-xs text-muted-foreground">
            {which === "start"
              ? "Drop fields here"
              : `Drop here to align ${sideName("end")}`}
          </span>
        )}
      </FieldDropZone>
    );
  };
  return (
    <div
      role="group"
      aria-label={name}
      className="grid min-w-0 flex-[1_1_14rem] grid-cols-2 gap-1"
    >
      {side("start")}
      {!line.centered && side("end")}
    </div>
  );
}

function SeparatorButton({
  line,
  name,
  onChange,
}: {
  line: EntryLine;
  name: string;
  onChange: (separator: EntryLine["separator"]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={`${name} separator: ${separatorNames[line.separator]}`}
          />
        }
      >
        <span aria-hidden="true">{separatorGlyphs[line.separator]}</span>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-auto">
        <PopoverHeader>
          <PopoverTitle>Separator</PopoverTitle>
          <PopoverDescription>Applies to the whole line.</PopoverDescription>
        </PopoverHeader>
        <ToggleGroup
          multiple={false}
          aria-label={`${name} separator`}
          variant="outline"
          size="sm"
          value={[line.separator]}
          onValueChange={(next) => {
            const separator = next[0] as EntryLine["separator"] | undefined;
            if (separator) {
              onChange(separator);
              setOpen(false);
            }
          }}
        >
          {Object.entries(separatorNames).map(([value, text]) => (
            <ToggleGroupItem
              key={value}
              value={value}
              aria-label={`Separator: ${text}`}
            >
              {text}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  );
}

function PlacementChip({
  fieldKey,
  items,
  lines,
  value,
  caption,
  selected,
  colorOf,
  weightOf,
  label,
  sideName,
  lineNumber,
  onMove,
  onStyle,
}: {
  fieldKey: string;
  items: EntryItem[];
  lines: EntryLine[];
  value: string | undefined;
  caption?: string;
  selected: boolean;
  colorOf: ColorOf;
  weightOf: WeightOf;
  label: (key: string) => string;
  sideName: (side: EntrySide) => "left" | "right";
  lineNumber: (lineId: string) => number;
  onMove: (target: EntryFieldTarget) => void;
  onStyle: (style: EntryStyle) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"section" | "entry">("section");
  const name = label(fieldKey);
  const isDate = ["dateRange", "issued", "expires"].includes(fieldKey);
  const displayValue = caption && value ? `${caption} ${value}` : value;
  const at = findPlacement(items, fieldKey);
  const style = at?.slot.style;
  const color = colorOf(fieldKey, style ?? defaultEntryStyle(fieldKey));
  const weight = weightOf(fieldKey, style ?? defaultEntryStyle(fieldKey));
  const marker = color?.effective && {
    ...explicitColorDisplay(color.effective.value),
    source:
      color.effective.source === "entry" ? "Entry color" : "Section color",
  };
  const dormant =
    !selected &&
    !at &&
    !!(color?.section || color?.entry || weight.section || weight.entry);
  const act = (target: EntryFieldTarget) => {
    setOpen(false);
    onMove(target);
  };
  // Icons point where the field goes on the canvas, which may run right to left.
  const rtl = sideName("start") === "right";
  const actions: {
    label: string;
    icon: LucideIcon;
    target: EntryFieldTarget;
  }[] = [];
  if (at) {
    const group = at.line[at.side];
    const other = at.side === "start" ? "end" : "start";
    const lineIndex = lines.indexOf(at.line);
    const lineTarget = (line: EntryLine | undefined) =>
      line && { type: "line" as const, lineId: line.id, side: at.side };
    if (at.index > 0)
      actions.push({
        label: `Before ${label(group[at.index - 1].fieldKey)}`,
        icon: rtl ? ArrowRight : ArrowLeft,
        target: { ...lineTarget(at.line)!, index: at.index - 1 },
      });
    if (at.index < group.length - 1)
      actions.push({
        label: `After ${label(group[at.index + 1].fieldKey)}`,
        icon: rtl ? ArrowLeft : ArrowRight,
        target: { ...lineTarget(at.line)!, index: at.index + 1 },
      });
    if (!at.line.centered)
      actions.push({
        label: `To the ${sideName(other)} side`,
        icon: sideName(other) === "right" ? ArrowRightToLine : ArrowLeftToLine,
        target: { type: "line", lineId: at.line.id, side: other },
      });
    const above = lineTarget(lines[lineIndex - 1]);
    if (above)
      actions.push({
        label: "To the line above",
        icon: ArrowUp,
        target: above,
      });
    const below = lineTarget(lines[lineIndex + 1]);
    if (below)
      actions.push({
        label: "To the line below",
        icon: ArrowDown,
        target: below,
      });
    if (group.length + at.line[other].length > 1)
      actions.push({
        label: "To a new line below",
        icon: rtl ? CornerDownLeft : CornerDownRight,
        target: {
          type: "new-line",
          lineId: crypto.randomUUID(),
          at: at.itemIndex + 1,
        },
      });
  } else {
    // The tray sits below the lines.
    for (const line of lines)
      actions.push({
        label: `To line ${lineNumber(line.id)}`,
        icon: ArrowUp,
        target: { type: "line", lineId: line.id, side: "start" },
      });
    actions.push({
      label: "To a new line",
      icon: Plus,
      target: { type: "new-line", lineId: crypto.randomUUID() },
    });
  }
  const placement = at
    ? `Line ${lineNumber(at.line.id)} · ${at.line.centered ? "Centered" : `${sideName(at.side) === "left" ? "Left" : "Right"} side`}`
    : "Not on a line · Prints on its own line after yours";
  return (
    <DragHandle
      drag={{ type: "field", fieldKey, label: name }}
      focusKey={`handle/${fieldKey}`}
    >
      {(handle) => (
        <span
          className={cn(
            "inline-flex max-w-full min-w-0 items-center rounded-md border bg-card shadow-xs has-data-popup-open:border-ring",
            draggableSurfaceClassName,
            !selected && "border-dashed opacity-70",
          )}
        >
          {handle}
          <Popover
            open={open}
            onOpenChange={(next) => {
              // Each opening starts with the section scope.
              if (next) setScope("section");
              setOpen(next);
            }}
          >
            <PopoverTrigger
              render={
                <button
                  type="button"
                  data-entry-focus={`chip/${fieldKey}`}
                  aria-label={`${name}: ${displayValue || "empty"}${style ? `, ${styleNames[style]}` : ""}${marker ? `, ${marker.label}, ${marker.source.toLowerCase()}` : ""}${selected ? "" : ", not selected"}`}
                  className="flex min-w-0 cursor-pointer flex-col items-start rounded-e-md py-0.5 pe-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <span
                className={cn(
                  "w-full max-w-40 truncate text-xs",
                  style && styleClasses[style],
                )}
              >
                {isDate && value ? (
                  <>
                    {caption && (
                      <>
                        <bdi>{caption}</bdi>{" "}
                      </>
                    )}
                    <bdi dir="ltr">{value}</bdi>
                  </>
                ) : (
                  value || name
                )}
              </span>
              <span className="flex items-center gap-1 text-[0.65rem] leading-tight text-muted-foreground">
                {marker && (
                  <span
                    aria-hidden="true"
                    data-field-color={marker.hex}
                    className="size-2 shrink-0 rounded-full border"
                    style={{ backgroundColor: marker.hex }}
                  />
                )}
                <span>
                  {name}
                  {style && style !== "secondary" && ` · ${styleNames[style]}`}
                  {marker && ` · ${marker.source}`}
                  {!selected && " · Not selected"}
                </span>
              </span>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="max-h-(--available-height) overflow-y-auto"
            >
              <PopoverHeader>
                <PopoverTitle>{name}</PopoverTitle>
                <PopoverDescription>{placement}</PopoverDescription>
                {!selected && (
                  <p className="text-xs leading-normal text-muted-foreground">
                    {dormant
                      ? "Not selected in Content & order. Its field settings apply when you select it."
                      : "Not selected in Content & order. It keeps this place and prints when you select it."}
                  </p>
                )}
              </PopoverHeader>
              {style && (
                <Field>
                  <FieldLabel>Style</FieldLabel>
                  <ToggleGroup
                    multiple={false}
                    aria-label={`${name} style`}
                    variant="outline"
                    size="sm"
                    value={[style]}
                    onValueChange={(next) => {
                      const chosen = next[0] as EntryStyle | undefined;
                      if (chosen) onStyle(chosen);
                    }}
                  >
                    {(Object.keys(styleNames) as EntryStyle[]).map((key) => (
                      <ToggleGroupItem
                        key={key}
                        value={key}
                        aria-label={`Style: ${styleNames[key]}`}
                      >
                        {styleNames[key]}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <FieldDescription>
                    Style sets the field’s typography. Weight can be overridden
                    below.
                  </FieldDescription>
                </Field>
              )}
              {(style || weight.section || weight.entry) && (
                <FieldWeightField name={name} weight={weight} />
              )}
              {fieldKey === "url" ? (
                <p className="text-xs text-muted-foreground">
                  Links use Link color in Layout › Text.
                </p>
              ) : (
                color && (
                  <FieldColorField
                    name={name}
                    color={color}
                    scope={scope}
                    onScope={setScope}
                  />
                )
              )}
              <Separator className="-mx-2.5 data-horizontal:w-auto" />
              <div
                role="group"
                aria-labelledby={`${id}-move`}
                className="-mx-1 flex flex-col"
              >
                <p
                  id={`${id}-move`}
                  className="px-1.5 pb-1 text-sm leading-snug font-medium"
                >
                  {at ? "Move" : "Place"}
                </p>
                {actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    className={cn(
                      actionRowClassName,
                      "[&_svg]:text-muted-foreground",
                    )}
                    onClick={() => act(action.target)}
                  >
                    <action.icon aria-hidden="true" />
                    <span className="min-w-0 truncate">{action.label}</span>
                  </button>
                ))}
              </div>
              {at && (
                <>
                  <Separator className="-mx-2.5 data-horizontal:w-auto" />
                  <button
                    type="button"
                    className={cn(
                      actionRowClassName,
                      "-mx-1 w-auto text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:bg-destructive/10 focus-visible:text-destructive dark:hover:bg-destructive/20 dark:focus-visible:bg-destructive/20",
                    )}
                    onClick={() => act({ type: "tray" })}
                  >
                    <CircleMinus aria-hidden="true" />
                    Take off this line
                  </button>
                </>
              )}
            </PopoverContent>
          </Popover>
        </span>
      )}
    </DragHandle>
  );
}

/** Set the weight of one field for its section or for the previewed entry. */
function FieldWeightField({
  name,
  weight,
}: {
  name: string;
  weight: ChipWeight;
}) {
  const id = useId();
  const [scope, setScope] = useState<"section" | "entry">("section");
  const entryScope = scope === "entry" && weight.entryName !== undefined;
  const stored = entryScope ? weight.entry : weight.section;
  const fromSection = entryScope ? weight.section : undefined;
  const inherited = fromSection ?? weight.style;
  return (
    <Field>
      <FieldLabel htmlFor={id}>Weight</FieldLabel>
      <LayoutWeightSelect
        id={id}
        label={`${name} weight`}
        value={stored}
        inherit={`Inherit · ${fontWeightDetails[inherited].label} from ${fromSection ? "section" : "style"}`}
        onChange={(next) =>
          weight.onSet(entryScope ? "entry" : "section", next)
        }
      />
      <ToggleGroup
        multiple={false}
        aria-label={`${name} weight applies to`}
        variant="outline"
        size="sm"
        className="max-w-full flex-wrap"
        value={[entryScope ? "entry" : "section"]}
        onValueChange={([next]) => {
          if (next === "entry" || next === "section") setScope(next);
        }}
      >
        <ToggleGroupItem
          value="section"
          aria-label={`Weight for all entries in ${weight.sectionName}`}
        >
          All entries in {weight.sectionName}
        </ToggleGroupItem>
        {weight.entryName !== undefined && (
          <ToggleGroupItem
            value="entry"
            aria-label={`Weight for ${weight.entryName}`}
          >
            Only {weight.entryName}
          </ToggleGroupItem>
        )}
      </ToggleGroup>
      {!entryScope && weight.entry && (
        <FieldDescription>
          {weight.entryName} uses {fontWeightDetails[weight.entry].label} from
          its entry override.
        </FieldDescription>
      )}
    </Field>
  );
}

/** Color one field for its section or for the previewed entry only. */
function FieldColorField({
  name,
  color,
  scope,
  onScope,
}: {
  name: string;
  color: ChipColor;
  scope: "section" | "entry";
  onScope: (scope: "section" | "entry") => void;
}) {
  const id = useId();
  const entryScope = scope === "entry" && color.entryName !== undefined;
  const stored = entryScope ? color.entry : color.section;
  const styleText = `Using style color (${templateSettingLabels[color.style.role]})`;
  const sectionShown = color.section
    ? explicitColorDisplay(color.section)
    : color.style;
  const inherited = entryScope ? sectionShown : color.style;
  const shown = stored ? explicitColorDisplay(stored) : inherited;
  const current = stored && canonicalPdfColor(stored);
  const swatches = [
    ...new Set<FieldColor>([
      ...FIELD_COLOR_TOKENS,
      ...(current && isHexColor(current) ? [current] : []),
    ]),
  ];
  const lowContrast = !!shown.hex && contrastAgainstWhite(shown.hex) < 4.5;
  const own =
    !entryScope && color.entry ? explicitColorDisplay(color.entry) : undefined;
  const description = entryScope
    ? color.entry
      ? `${color.entryName} color: ${shown.label}.`
      : color.section
        ? `Using section color: ${sectionShown.label}.`
        : `${styleText}.`
    : color.section
      ? `Section color: ${shown.label}.`
      : `${styleText}.`;
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={`${id}-color`}>Color</FieldLabel>
        <ColorChoicePopover<FieldColor>
          id={`${id}-color`}
          label={`${name} color`}
          display={shown}
          inheritLabel={entryScope ? "Use section color" : "Use style color"}
          inheritHex={inherited.hex}
          current={current}
          swatches={swatches}
          describe={explicitColorDisplay}
          customStart={shown.hex ?? "#000000"}
          describedBy={`${id}-description${lowContrast ? ` ${id}-contrast` : ""}`}
          onSelect={(next) => {
            if ((next && canonicalPdfColor(next)) !== current)
              color.onSet(entryScope ? "entry" : "section", next);
          }}
        />
      </div>
      <ToggleGroup
        multiple={false}
        aria-label={`${name} color applies to`}
        variant="outline"
        size="sm"
        className="max-w-full flex-wrap"
        value={[entryScope ? "entry" : "section"]}
        onValueChange={(next) => {
          const chosen = next[0] as "section" | "entry" | undefined;
          if (chosen) onScope(chosen);
        }}
      >
        <ToggleGroupItem value="section">
          All entries in {color.sectionName}
        </ToggleGroupItem>
        {color.entryName !== undefined && (
          <ToggleGroupItem value="entry">
            Only {color.entryName}
          </ToggleGroupItem>
        )}
      </ToggleGroup>
      <FieldDescription id={`${id}-description`}>
        {description}
        {own && ` ${color.entryName} prints ${own.label} (its own color).`}
      </FieldDescription>
      {lowContrast && (
        <Alert variant="attention" role="status" id={`${id}-contrast`}>
          <AlertDescription>
            Contrast is below 4.5:1 on the white PDF page.
          </AlertDescription>
        </Alert>
      )}
    </Field>
  );
}
