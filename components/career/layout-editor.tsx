"use client";

import { Mail, Phone, RotateCcw } from "lucide-react";
import { Fragment, type ReactNode, useId, useState } from "react";

import { EntryArrangementFields } from "@/components/career/entry-layout-editor";
import {
  ChangedMark,
  LayoutChoiceGroup,
  LayoutFieldReset,
  LayoutNumberInput,
  LayoutWeightSelect,
} from "@/components/career/layout/layout-controls";
import {
  groupKeys,
  layoutGroups,
} from "@/components/career/layout/layout-groups";
import { LayoutColorPicker } from "@/components/career/layout-color-picker";
import { LinkIcon } from "@/components/content/link-icon";
import { LayoutFieldGrid } from "@/components/output/layout/layout-field-grid";
import { layoutSettingIcons } from "@/components/output/layout/layout-icon";
import { MarginGuide } from "@/components/output/layout/margin-guide";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DisclosureChevron,
  DisclosureGuide,
  DisclosureLabel,
  disclosureTriggerClassName,
} from "@/components/ui/disclosure";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  canonicalFieldColors,
  emptySectionItem,
  entryLayoutsDraftSchema,
} from "@/lib/career/entry-layout";
import {
  contactRows,
  resolvedContactAlignment,
  templateSettings,
} from "@/lib/career/layout";
import {
  resolvedLayoutColor,
  templateDimensionDisplay,
  templateDimensionExplanation,
  templateDimensionValue,
} from "@/lib/career/layout-display";
import { layoutSchema, resumeLayoutSchema } from "@/lib/career/model";
import { canonicalPdfColors, type LayoutColorRole } from "@/lib/output/colors";
import type {
  CareerDocument,
  CareerResume,
} from "@/types-and-constants/career";
import {
  appLayoutDefaults,
  ARRANGEMENT_GROUP,
  automaticLayoutKeys,
  dependentLayoutFields,
  layoutChoices,
  layoutExtraLabels,
  type LayoutRow,
  layoutSwitches,
  layoutValueLabels,
  optionalLayoutDefaults,
} from "@/types-and-constants/layout";
import {
  fontWeightDetails,
  fontWeights,
  numericLayoutControls,
  templateSettingLabels,
  type TemplateSettings,
} from "@/types-and-constants/output";

const hints: Record<string, string> = {
  targetPages:
    "Warning threshold only; content is never removed or automatically fitted.",
  contactLocation:
    "Combined prints city and country as one location item, in their Content & order sequence.",
};

export function LayoutResetButton({
  label,
  description,
  disabled,
  onReset,
}: {
  label: string;
  description: string;
  disabled: boolean;
  onReset: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      aria-label={description}
      disabled={disabled}
      onClick={onReset}
    >
      <RotateCcw aria-hidden="true" data-icon="inline-start" />
      {label}
    </Button>
  );
}

/** Focus targets that name one section of the arrangement controls. */
const sectionFocus = /^(?:pageBreaks|arrangements)\/(.+)$/;

/** Split a label's trailing unit, such as "Left margin (mm)", so the unit can sit in the input. */
function splitUnit(label: string, fallback?: string) {
  const match = /^(.*?)\s*\(([^)]+)\)$/.exec(label);
  return match
    ? { label: match[1], unit: match[2] }
    : { label, unit: fallback };
}

function optionName(option: string) {
  const weight = fontWeights.find((value) => value === option);
  return weight
    ? fontWeightDetails[weight].label
    : (layoutValueLabels[option] ?? option[0].toUpperCase() + option.slice(1));
}

/** Render draft appearance grouped by resume part, with group and setting resets; only the caller can commit or compile it.
 * @param props Draft values, immutable reset defaults, and optional guarded content navigation.
 * @returns Shared controls for resume, preset, and Resume defaults appearance editors.
 * @example <LayoutFields values={draft} defaults={savedDefaults} onChange={change} resumeLayout />
 */
export function LayoutFields({
  values,
  onChange,
  contacts = [],
  editContacts,
  defaults = appLayoutDefaults,
  resumeLayout = false,
  focusField,
  entries,
}: {
  values: unknown;
  onChange: (value: unknown) => void;
  contacts?: string[];
  editContacts?: () => void;
  defaults?: CareerResume["layout"];
  resumeLayout?: boolean;
  focusField?: string;
  /** Resume context for entry arrangements; omitted for presets and Resume defaults. */
  entries?: {
    document: CareerDocument;
    resume: CareerResume;
    onDraggingChange?: (dragging: boolean) => void;
  };
}) {
  const id = useId();
  const [opened, setOpened] = useState<Record<string, boolean>>({
    "Page & margins": true,
    Text: true,
  });
  // Reveal a newly requested field once, so its group can still be collapsed.
  const [revealed, setRevealed] = useState<string>();
  if (revealed !== focusField) {
    setRevealed(focusField);
    const group = layoutGroups.find(
      (group) =>
        focusField !== undefined &&
        (sectionFocus.test(focusField)
          ? group.name === ARRANGEMENT_GROUP
          : groupKeys(group).includes(focusField)),
    );
    if (group) setOpened({ ...opened, [group.name]: true });
  }
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const raw = (values && typeof values === "object" ? values : {}) as Record<
    string,
    unknown
  >;
  const data: Record<string, unknown> = {
    ...raw,
    contactLocation: raw.contactLocation ?? "separate",
  };
  const parsed = resumeLayoutSchema.safeParse(values);
  const issues = parsed.success ? [] : parsed.error.issues;
  const copiedDefaults = layoutSchema.safeParse(data.defaults);
  const copiedBaseline = (resumeLayout && copiedDefaults.success
    ? copiedDefaults.data
    : defaults) as unknown as Record<string, unknown>;
  const baseline: Record<string, unknown> = {
    ...copiedBaseline,
    contactLocation: copiedBaseline.contactLocation ?? "separate",
  };
  const comparedData = canonicalPdfColors(data);
  const comparedBaseline = canonicalPdfColors(baseline);
  const comparisonValue = (layout: Record<string, unknown>, key: string) =>
    layout[key] === undefined ? optionalLayoutDefaults[key] : layout[key];
  const changed = (key: string) =>
    JSON.stringify(comparisonValue(comparedData, key)) !==
    JSON.stringify(comparisonValue(comparedBaseline, key));
  const changeLayout = (updates: Record<string, unknown>) => {
    // Display fallbacks are independent of the values the user edits.
    const next = { ...raw, ...updates };
    for (const key of ["contactAlignment", "contactColor", "contactItemGap"]) {
      if (
        Object.hasOwn(updates, key) &&
        (next[key] === optionalLayoutDefaults[key] || next[key] === undefined)
      )
        delete next[key];
    }
    onChange(next);
  };
  const change = (key: string, value: unknown) =>
    changeLayout({ [key]: value });
  // An unfinished link gap keeps the other arrangements counted and resettable.
  const entryLayouts = entryLayoutsDraftSchema
    .optional()
    .safeParse(data.entryLayouts).data;
  /** Restore frozen section settings and clear entry overrides. */
  const resetArrangement = () => {
    const sections = (entryLayouts?.sections ?? []).flatMap(
      ({
        colors: _colors,
        weights: _weights,
        keep: _keep,
        linkAppearance: _links,
        ...item
      }) => {
        void _colors;
        void _weights;
        void _keep;
        void _links;
        const restored = {
          ...item,
          rule: structuredClone(item.defaults),
          ...(item.defaultColors && { colors: { ...item.defaultColors } }),
          ...(item.defaultWeights && { weights: { ...item.defaultWeights } }),
          ...(item.defaultKeep && { keep: item.defaultKeep }),
          ...(item.defaultLinkAppearance && {
            linkAppearance: { ...item.defaultLinkAppearance },
          }),
        };
        return emptySectionItem(restored) ? [] : [restored];
      },
    );
    changeLayout({
      entryLayouts: sections.length
        ? { version: 1, sections, entries: [] }
        : undefined,
    });
  };
  const sortedEntries = (value: object | undefined) =>
    JSON.stringify(Object.entries(value ?? {}).sort());
  const sortedColors = (colors: object | undefined) =>
    sortedEntries(canonicalFieldColors(colors) as object | undefined);
  const arrangementChanges =
    (entryLayouts?.entries.length ?? 0) +
    (entryLayouts?.entryColors?.length ?? 0) +
    (entryLayouts?.entryWeights?.length ?? 0) +
    (entryLayouts?.sections ?? []).filter(
      (item) =>
        JSON.stringify(item.rule) !== JSON.stringify(item.defaults) ||
        sortedColors(item.colors) !== sortedColors(item.defaultColors) ||
        sortedEntries(item.weights) !== sortedEntries(item.defaultWeights) ||
        item.keep !== item.defaultKeep,
    ).length +
    (entryLayouts?.sections ?? []).reduce(
      (count, { linkAppearance, defaultLinkAppearance }) =>
        count +
        Number(linkAppearance?.icons !== defaultLinkAppearance?.icons) +
        Number(
          linkAppearance?.arrangement !== defaultLinkAppearance?.arrangement,
        ) +
        Number(linkAppearance?.gapPt !== defaultLinkAppearance?.gapPt),
      0,
    );
  const reusableRules = layoutSchema.shape.entryRules.safeParse(
    data.entryRules,
  ).data;
  const guide = layoutSchema.safeParse({
    ...appLayoutDefaults,
    ...Object.fromEntries(
      ["paper", "marginTop", "marginBottom", "marginLeft", "marginRight"].map(
        (key) => [key, data[key]],
      ),
    ),
  });
  const display = (key: string, value: unknown) =>
    value === "template-default"
      ? String(templateDimensionDisplay(key))
      : Array.isArray(value)
        ? value.join(", ")
        : String(value ?? "");
  /** Readable default for reset names and tooltips. */
  const describe = (key: string, value: unknown, unit?: string) => {
    if (layoutSwitches[key])
      return value === layoutSwitches[key].on ? "On" : "Off";
    if (value === "template-default") {
      const rule = templateDimensionDisplay(key);
      const resolved = templateDimensionValue(key, data.fontSize);
      const amount =
        resolved === undefined ? "" : `${resolved}${unit ? ` ${unit}` : ""}`;
      return typeof rule === "number"
        ? `Auto (${amount})`
        : amount
          ? `${rule} (${amount})`
          : rule;
    }
    if (layoutChoices[key] && typeof value === "string")
      return optionName(value);
    if (Array.isArray(value)) return value.length ? value.join(", ") : "None";
    return `${String(value ?? "")}${unit && typeof value === "number" ? ` ${unit}` : ""}`;
  };
  const isInactive = (key: string) =>
    (key === "iconColor" && data.contactIcons === "off") ||
    (["dividerThickness", "dividerColor"].includes(key) &&
      data.sectionDivider === "off") ||
    (["pageNumberAlignment", "pageNumberFormat"].includes(key) &&
      data.pageNumbering === "hidden") ||
    (key === "contactRowSizes" && data.contactRows !== "custom");

  /** Choose new contact rows by marking the contacts that start one. */
  const rowBreaks = (sizes: number[]) => {
    let total = 0;
    const breaks = sizes
      .map((size) => (total += size))
      .filter((index) => index < contacts.length);
    return (
      <FieldSet className="gap-2">
        <FieldLegend variant="label" className="mb-0">
          Start a new row before
        </FieldLegend>
        {contacts.slice(1).map((contact, offset) => {
          const position = offset + 1;
          return (
            <Field key={position} orientation="horizontal">
              <Checkbox
                id={`${id}-row-${position}`}
                checked={breaks.includes(position)}
                onCheckedChange={(checked) => {
                  const next = [
                    ...new Set(
                      checked
                        ? [...breaks, position]
                        : breaks.filter((index) => index !== position),
                    ),
                  ].sort((a, b) => a - b);
                  const bounds = [0, ...next, contacts.length];
                  change(
                    "contactRowSizes",
                    bounds.slice(1).map((end, index) => end - bounds[index]),
                  );
                }}
              />
              <FieldLabel
                htmlFor={`${id}-row-${position}`}
                className="font-normal"
              >
                {contact}
              </FieldLabel>
            </Field>
          );
        })}
      </FieldSet>
    );
  };

  const renderField = (key: string): ReactNode => {
    if (key === "entryLayouts" || key === "entryRules") return null;
    if (
      key === "credentialDateCaptions" &&
      entries &&
      data[key] !== "on" &&
      !entries.document.sections.some(({ kind }) => kind === "certifications")
    )
      return null;
    const error = issues.find((issue) => issue.path[0] === key)?.message;
    const inactive = isInactive(key);
    if (inactive && !error) return null;
    const numeric = numericLayoutControls.find(
      (control) => control.key === key,
    );
    const fullLabel =
      layoutSwitches[key]?.label ??
      layoutExtraLabels[key] ??
      templateSettingLabels[key as keyof typeof templateSettingLabels] ??
      key;
    const fieldId = `${id}-${key}`;
    if (key.endsWith("Color"))
      return (
        <LayoutColorPicker
          key={key}
          id={fieldId}
          label={fullLabel}
          setting={key as LayoutColorRole}
          layout={data as CareerResume["layout"]}
          defaults={baseline as CareerResume["layout"]}
          disabled={inactive}
          error={error}
          change={(value) => change(key, value)}
        />
      );
    const { label, unit } = splitUnit(
      fullLabel,
      key === "contactItemGap" ? "pt" : numeric?.unit,
    );
    const current = comparisonValue(data, key);
    const value = comparisonValue(baseline, key);
    const isChanged = changed(key);
    const reset = () => change(key, structuredClone(value));
    const automaticRule = automaticLayoutKeys.has(key)
      ? templateDimensionDisplay(key)
      : undefined;
    const automaticValue = automaticLayoutKeys.has(key)
      ? templateDimensionValue(key, data.fontSize)
      : undefined;
    // The input shows the number Auto produces now; the hint keeps its rule.
    const automatic = automaticValue ?? automaticRule;
    const hint =
      [
        typeof automaticRule === "string" &&
          (automaticValue === undefined
            ? `Auto: ${automaticRule}.`
            : `Auto: ${automaticRule}, currently ${automaticValue}${unit ? ` ${unit}` : ""}.`),
        hints[key] ??
          templateDimensionExplanation(key) ??
          (numeric && "description" in numeric
            ? numeric.description
            : undefined),
      ]
        .filter(Boolean)
        .join(" ") || undefined;
    const notes = [
      key === "phoneWhatsApp" &&
        "Include the country code in the phone number in Profile.",
      key === "credentialDateCaptions" &&
        "Adds “Issued” and “Expires” before certification dates. Edit the labels in Wording.",
      key === "contactAlignment" &&
        current === "space-between" &&
        "Spreads each row across the page between the margins.",
      key === "contactItemGap" &&
        data.contactAlignment === "space-between" &&
        "Minimum gap when contacts are spread across the row.",
      inactive &&
        error &&
        "This retained value needs correction before Save, even while its feature is disabled.",
    ].filter((note): note is string => !!note);
    const sizes =
      Array.isArray(data.contactRowSizes) &&
      data.contactRowSizes.every((size) => Number.isInteger(size))
        ? (data.contactRowSizes as number[])
        : undefined;
    const checklist = key === "contactRowSizes" && contacts.length > 1 && sizes;
    if (key === "contactRowSizes" && !checklist)
      notes.push(
        "Items in each row, e.g. 3, 2. Extra contacts wrap in a final row; unused rows are ignored.",
      );
    const describedBy =
      [
        notes.length ? `${fieldId}-description` : undefined,
        error ? `${fieldId}-error` : undefined,
      ]
        .filter(Boolean)
        .join(" ") || undefined;
    const description = notes.length > 0 && (
      <FieldDescription id={`${fieldId}-description`}>
        {notes.join(" ")}
      </FieldDescription>
    );
    const errorText = error && (
      <FieldError id={`${fieldId}-error`}>{error}</FieldError>
    );
    const margin = key.startsWith("margin");
    const Icon = numeric
      ? layoutSettingIcons[key as keyof TemplateSettings]
      : undefined;

    let body: ReactNode;
    if (layoutSwitches[key]) {
      body = (
        <Field data-invalid={!!error} orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor={fieldId} className="items-center">
              {label}
              {isChanged && <ChangedMark />}
            </FieldLabel>
            {description}
            {errorText}
          </FieldContent>
          <Switch
            id={fieldId}
            checked={current === layoutSwitches[key].on}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            onCheckedChange={(checked) =>
              change(
                key,
                checked ? layoutSwitches[key].on : layoutSwitches[key].off,
              )
            }
          />
        </Field>
      );
    } else if (checklist) {
      body = (
        <Field data-invalid={!!error}>
          <div className="flex min-h-6 min-w-0 items-center gap-1.5">
            {isChanged && <ChangedMark />}
            {isChanged && (
              <LayoutFieldReset
                label={label}
                defaultText={describe(key, value)}
                onReset={reset}
              />
            )}
          </div>
          {rowBreaks(checklist)}
          {description}
          {errorText}
        </Field>
      );
    } else {
      const options = layoutChoices[key];
      let control: ReactNode;
      if (options === fontWeights)
        control = (
          <LayoutWeightSelect
            id={fieldId}
            value={fontWeights.find((weight) => weight === current)}
            invalid={!!error}
            describedBy={describedBy}
            onChange={(next) => next && change(key, next)}
          />
        );
      else if (key === "contactRows")
        control = (
          <Select
            items={options.map((option) => ({
              value: option,
              label: optionName(option),
            }))}
            value={String(data[key] ?? "")}
            onValueChange={(next) => next && change(key, next)}
          >
            <SelectTrigger
              id={fieldId}
              aria-invalid={!!error}
              aria-describedby={describedBy}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {options.map((option) => (
                  <SelectItem key={option} value={option}>
                    {optionName(option)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        );
      else if (options)
        control = (
          <LayoutChoiceGroup
            id={fieldId}
            settingKey={key}
            label={label}
            options={options}
            name={optionName}
            value={String(current ?? "")}
            describedBy={describedBy}
            onChange={(next) => change(key, next)}
          />
        );
      else if (key === "contactRowSizes")
        control = (
          <Input
            id={fieldId}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            value={display(key, current)}
            onChange={(event) => {
              const text = event.target.value;
              change(
                key,
                text.trim() &&
                  text.split(",").every((part) => /^\s*\d+\s*$/.test(part))
                  ? text.split(",").map(Number)
                  : text.trim()
                    ? text
                    : [],
              );
            }}
          />
        );
      else
        control = (
          <LayoutNumberInput
            id={fieldId}
            label={label}
            unit={unit}
            value={current}
            control={numeric}
            automatic={automatic}
            invalid={!!error}
            describedBy={describedBy}
            onChange={(next) => change(key, next)}
          />
        );
      body = (
        <Field
          data-invalid={!!error}
          onMouseEnter={() => margin && setHovered(key)}
          onMouseLeave={() => margin && setHovered(null)}
          onFocusCapture={() => margin && setFocused(key)}
          onBlurCapture={(event) => {
            if (margin && !event.currentTarget.contains(event.relatedTarget))
              setFocused(null);
          }}
        >
          <div className="flex min-h-6 min-w-0 items-center gap-1.5">
            <FieldLabel htmlFor={fieldId} className="min-w-0 items-center">
              {Icon && (
                <Icon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              )}
              {label}
              {unit && <span className="sr-only"> ({unit})</span>}
            </FieldLabel>
            {hint && <InfoHint label={label}>{hint}</InfoHint>}
            {isChanged && <ChangedMark />}
            {isChanged && (
              <LayoutFieldReset
                label={label}
                defaultText={describe(key, value, unit)}
                onReset={reset}
              />
            )}
          </div>
          {control}
          {description}
          {errorText}
        </Field>
      );
    }
    return (
      <div
        key={key}
        data-preview-field={key}
        tabIndex={focusField === key ? -1 : undefined}
        className={
          key === "paper" ? "col-span-full flex flex-col gap-4" : "min-w-0"
        }
      >
        {body}
        {key === "paper" &&
          (guide.success ? (
            <MarginGuide
              values={templateSettings(guide.data)}
              active={hovered ?? focused}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Correct paper and margin values to show the margin guide.
            </p>
          ))}
      </div>
    );
  };

  const renderRow = (row: LayoutRow): ReactNode => {
    if (typeof row !== "string") {
      const fields = row.map(renderField).filter(Boolean);
      return (
        fields.length > 0 && (
          <div
            key={row.join("/")}
            className="col-span-full grid min-w-0 grid-cols-1 items-start gap-4 @min-[22rem]/layout-fields:grid-cols-2"
          >
            {fields}
          </div>
        )
      );
    }
    const field = renderField(row);
    const dependents = dependentLayoutFields[row];
    if (!dependents) return field;
    const nested = dependents.map(renderField).filter(Boolean);
    // Keep the parent control mounted while its dependent fields appear or disappear.
    return (
      <div key={row} className="flex min-w-0 flex-col gap-3">
        {field}
        {nested.length > 0 && (
          <div className="flex min-w-0 flex-col gap-4 border-s border-border ps-4">
            {nested}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {!resumeLayout && <StyleSample values={values} />}
      {issues.some((issue) => issue.path[0] === "defaults") && (
        <FieldError>
          Layout defaults are invalid. Apply a valid preset or reconcile this
          draft before saving.
        </FieldError>
      )}
      {layoutGroups.map((group, groupIndex) => {
        const keys = groupKeys(group);
        const arrangement = resumeLayout && group.name === ARRANGEMENT_GROUP;
        const changes = arrangement
          ? arrangementChanges
          : keys.filter(changed).length;
        const countId = `${id}-group-${groupIndex}-changes`;
        return (
          <Collapsible
            key={group.name}
            open={
              opened[group.name] ||
              issues.some((issue) => keys.includes(String(issue.path[0])))
            }
            onOpenChange={(value) =>
              setOpened({ ...opened, [group.name]: value })
            }
          >
            <CollapsibleTrigger
              render={<Button variant="ghost" />}
              className={disclosureTriggerClassName}
              aria-describedby={changes ? countId : undefined}
            >
              <DisclosureChevron />
              <group.icon aria-hidden="true" />
              <DisclosureLabel>{group.name}</DisclosureLabel>
              {changes > 0 && (
                <Badge variant="secondary" aria-hidden="true">
                  {changes} changed
                </Badge>
              )}
            </CollapsibleTrigger>
            {changes > 0 && (
              <span id={countId} className="sr-only">
                {changes} changed from defaults
              </span>
            )}
            <CollapsibleContent keepMounted>
              <DisclosureGuide className="flex flex-col gap-5">
                <div className="flex justify-end">
                  <LayoutResetButton
                    label={
                      resumeLayout ? "Reset group" : "Reset to app defaults"
                    }
                    description={`Reset ${group.name} to ${resumeLayout ? "layout" : "app"} defaults`}
                    disabled={changes === 0}
                    onReset={() =>
                      arrangement
                        ? resetArrangement()
                        : changeLayout(
                            Object.fromEntries(
                              keys.map((key) => [
                                key,
                                structuredClone(comparisonValue(baseline, key)),
                              ]),
                            ),
                          )
                    }
                  />
                </div>
                {group.name === "Header & contacts" && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted-foreground">
                        Contacts:
                      </span>
                      {contacts.length ? (
                        contacts.map((contact, index) => (
                          <Badge
                            key={index}
                            variant="outline"
                            className="max-w-full"
                          >
                            <span className="truncate">{contact}</span>
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          None selected
                        </span>
                      )}
                      {editContacts && (
                        <Button
                          type="button"
                          variant="link"
                          size="xs"
                          onClick={editContacts}
                        >
                          Edit profile content
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Full name is required. Empty values are omitted.
                    </p>
                  </div>
                )}
                {group.sections.map((section, index) => {
                  const rows = section.rows.map(renderRow).filter(Boolean);
                  if (!rows.length) return null;
                  const grid = (
                    <LayoutFieldGrid layout="pair">{rows}</LayoutFieldGrid>
                  );
                  return section.title ? (
                    <FieldSet key={section.title} className="gap-3">
                      <FieldLegend
                        variant="label"
                        className="mb-0 text-xs text-muted-foreground"
                      >
                        {section.title}
                      </FieldLegend>
                      {grid}
                    </FieldSet>
                  ) : (
                    <Fragment key={index}>{grid}</Fragment>
                  );
                })}
                {group.name === "Text" && (
                  <p className="text-xs text-muted-foreground">
                    In PDFs, Arabic text uses Regular for ExtraLight and Light.
                  </p>
                )}
                {group.name === ARRANGEMENT_GROUP &&
                  (entries ? (
                    <EntryArrangementFields
                      document={entries.document}
                      resume={entries.resume}
                      value={data.entryLayouts}
                      layout={data as CareerResume["layout"]}
                      onChange={(value) =>
                        changeLayout({ entryLayouts: value })
                      }
                      onDraggingChange={entries.onDraggingChange}
                      focusSectionId={focusField?.match(sectionFocus)?.[1]}
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {reusableRules?.rules.length
                        ? `Includes arrangement settings for ${reusableRules.rules.map(({ label }) => label).join(", ")}. Loading binds each to the section with the same name, or to the only section of its kind. Change them in a resume’s Layout.`
                        : "Use Save layout as preset in a resume’s Layout to capture section arrangements and field appearance."}
                    </p>
                  ))}
              </DisclosureGuide>
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </div>
  );
}

/** Show fictional appearance feedback without compiling or claiming PDF pagination. */
export function StyleSample({ values }: { values: unknown }) {
  const parsed = resumeLayoutSchema.safeParse(values);
  if (!parsed.success)
    return (
      <p className="text-xs text-muted-foreground">
        Style sample is available when layout values are valid.
      </p>
    );
  const value = parsed.data;
  const color = (key: LayoutColorRole) => resolvedLayoutColor(value, key).hex;
  const phone = "+1 (202) 555-0147";
  const whatsApp = value.phoneWhatsApp === "on";
  const alignment = resolvedContactAlignment(value);
  const itemGap =
    typeof value.contactItemGap === "number" ? value.contactItemGap : 8;
  const hasSeparator = value.contactSeparator !== "space";
  const gutter = hasSeparator ? itemGap / 2 : itemGap;
  const justify = {
    left: "flex-start",
    center: "center",
    right: "flex-end",
    "space-between": "space-between",
  };
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-xs text-muted-foreground">
        Style sample: illustrative, not your PDF. Wrapping and pagination may
        differ.
      </figcaption>
      <div
        dir="ltr"
        className="overflow-hidden rounded-lg border p-4"
        style={{
          background: "white",
          color: color("bodyColor"),
          fontFamily: value.font === "source-serif" ? "serif" : "sans-serif",
          fontSize: value.fontSize,
          lineHeight: value.lineHeight,
        }}
      >
        <div
          style={{
            textAlign: value.headerAlignment,
            marginBottom:
              value.headerGap === "template-default" ? 12 : value.headerGap,
          }}
        >
          <div
            style={{
              fontSize:
                value.nameSize === "template-default" ? 20 : value.nameSize,
              fontWeight: fontWeightDetails[value.nameWeight].css,
            }}
          >
            Alex Example
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              color: color("contactColor"),
              gap: value.contactRowGap,
              marginTop:
                value.nameContactGap === "template-default"
                  ? 8
                  : value.nameContactGap,
            }}
          >
            {contactRows(
              [
                "alex@example.com",
                ...(value.contactLocation === "combined"
                  ? ["Example City, Country"]
                  : ["Example City", "Country"]),
                "example.com",
                phone,
              ],
              value,
            ).map((row, index) => (
              <div
                key={index}
                className="flex flex-wrap items-center"
                style={{
                  columnGap: gutter,
                  justifyContent:
                    justify[
                      row.length === 1 && alignment === "space-between"
                        ? value.headerAlignment
                        : alignment
                    ],
                }}
              >
                {row.map((contact, i) => {
                  const linked = contact === phone && whatsApp;
                  const Icon = contact === phone ? Phone : Mail;
                  return (
                    <span key={contact} className="inline-flex items-center">
                      {i > 0 && hasSeparator && (
                        <span
                          aria-hidden="true"
                          style={{ marginInlineEnd: gutter }}
                        >
                          {value.contactSeparator === "bar" ? "|" : "\u00b7"}
                        </span>
                      )}
                      {value.contactIcons === "on" &&
                        (linked ? (
                          <LinkIcon
                            type="whatsapp"
                            className="me-1 size-3"
                            style={{ color: color("iconColor") }}
                          />
                        ) : (
                          <Icon
                            aria-hidden="true"
                            className="me-1 size-3"
                            style={{ color: color("iconColor") }}
                          />
                        ))}
                      <span>{contact}</span>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div
          style={{
            color: color("headingColor"),
            fontSize:
              value.sectionSize === "template-default" ? 12 : value.sectionSize,
            fontWeight: fontWeightDetails[value.sectionWeight].css,
            borderBottom:
              value.sectionDivider === "on"
                ? `${value.dividerThickness === "template-default" ? 1 : value.dividerThickness}px solid ${color("dividerColor")}`
                : undefined,
          }}
        >
          {value.sectionCasing === "uppercase" ? "EXPERIENCE" : "Experience"}
        </div>
        <div
          style={{
            marginTop:
              value.sectionBelow === "template-default"
                ? 8
                : value.sectionBelow * 3.78,
            marginBottom:
              value.entryGap === "template-default" ? 7 : value.entryGap,
          }}
        >
          <div
            style={{
              fontSize:
                value.entryTitleSize === "template-default"
                  ? value.fontSize
                  : value.entryTitleSize,
              fontWeight: fontWeightDetails[value.entryTitleWeight].css,
            }}
          >
            Example role
          </div>
          <div
            style={{
              fontSize:
                value.entrySubtitleSize === "template-default"
                  ? value.fontSize
                  : value.entrySubtitleSize,
              color: color("secondaryColor"),
              fontWeight: fontWeightDetails[value.entrySubtitleWeight].css,
            }}
          >
            Example organization
          </div>
          <p
            style={{
              marginTop:
                value.beforeDetailsGap === "template-default"
                  ? 6
                  : value.beforeDetailsGap,
            }}
          >
            {value.bulletMarker === "dash"
              ? "-"
              : value.bulletMarker === "hollow-circle"
                ? "o"
                : "\u2022"}{" "}
            Meaningful work and a measurable achievement.
          </p>
          <span style={{ color: color("linkColor") }}>example.com/project</span>
        </div>
      </div>
    </figure>
  );
}
