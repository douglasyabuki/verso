"use client";

import { cn } from "cn";
import { Check, ChevronRight } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  contrastAgainstWhite,
  printSwatchColors,
  resolvedLayoutColor,
} from "@/lib/career/layout-display";
import {
  canonicalPdfColor,
  type HexColor,
  isHexColor,
  type LayoutColorRole,
  pdfColorHex,
} from "@/lib/output/colors";
import type { CareerResume } from "@/types-and-constants/career";
import { pdfColorPresets } from "@/types-and-constants/output";

type Color = NonNullable<CareerResume["layout"][LayoutColorRole]>;

const inheritLabels: Partial<Record<LayoutColorRole, string>> = {
  contactColor: "Automatic · Match body text",
  linkColor: "Automatic · Follow section color",
};

const recommended: Record<LayoutColorRole, readonly Color[]> = {
  headingColor: [
    "black",
    "dark-gray",
    "dark-navy",
    "dark-teal",
    "dark-burgundy",
  ],
  bodyColor: ["black", "dark-gray"],
  secondaryColor: ["dark-gray", "black"],
  linkColor: [printSwatchColors.linkBlue, "dark-navy"],
  contactColor: ["black", "dark-gray", "dark-navy", printSwatchColors.linkBlue],
  iconColor: ["dark-gray", "black"],
  dividerColor: [printSwatchColors.mediumGray, "dark-gray"],
};

const choiceRowClassName =
  "flex min-h-7 w-full cursor-default rounded-md px-1.5 py-1 text-start text-sm outline-hidden select-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** Choose an explicit color or inherit one, from swatches or a custom hex.
 * Owns only its open panel and custom input; every choice goes to `onSelect`.
 * @param props Trigger identity and label, the inherit row, current value, swatches, and selection callback.
 * @returns A swatch trigger whose popover lists the inherit row, swatches, and a Custom color submenu.
 * @example <ColorChoicePopover id="title-color" label="Title color" display={shown} inheritLabel="Use style color" inheritHex="#000000" current={undefined} swatches={["black"]} describe={explicitColorDisplay} customStart="#000000" onSelect={set} />
 */
export function ColorChoicePopover<V extends string>({
  id,
  label,
  display,
  inheritLabel,
  inheritHex,
  current,
  swatches,
  describe,
  customStart,
  disabled = false,
  invalid = false,
  describedBy,
  onSelect,
  children,
}: {
  id: string;
  label: string;
  /** What the trigger shows: the effective color at this scope. */
  display: { label: string; hex?: HexColor };
  inheritLabel: string;
  inheritHex?: HexColor;
  /** The stored value at this scope; undefined presses the inherit row. */
  current: V | HexColor | undefined;
  swatches: readonly (V | HexColor)[];
  describe: (value: V | HexColor) => { label: string; hex?: HexColor };
  customStart: HexColor;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onSelect: (value: V | HexColor | undefined) => void;
  /** Notes shown after the swatches. */
  children?: ReactNode;
}) {
  const [openPanel, setOpenPanel] = useState<"swatches" | "custom" | null>(
    null,
  );
  const [customInput, setCustomInput] = useState<{
    text: string;
    picker: HexColor;
  }>({
    text: "",
    picker: pdfColorPresets.black.hex,
  });
  const trigger = useRef<HTMLButtonElement>(null);
  const hexInput = useRef<HTMLInputElement>(null);
  const validHex = isHexColor(customInput.text)
    ? canonicalPdfColor(customInput.text)
    : null;

  const changeCustomOpen = (next: boolean) => {
    if (next) setCustomInput({ text: customStart, picker: customStart });
    const panel = next ? "custom" : "swatches";
    setOpenPanel((current) => (current === null ? null : panel));
  };
  const select = (value: V | HexColor | undefined) => {
    onSelect(value);
    setOpenPanel(null);
  };
  const editHex = (text: string) =>
    setCustomInput((input) => ({
      text,
      picker: isHexColor(text) ? canonicalPdfColor(text) : input.picker,
    }));
  const applyHex = () => {
    if (validHex) select(validHex);
  };
  const row = (
    key: string,
    option: { label: string; hex?: HexColor },
    pressed: boolean,
    value: V | HexColor | undefined,
  ) => (
    <button
      key={key}
      type="button"
      className={cn(choiceRowClassName, "items-center gap-1.5")}
      aria-pressed={pressed}
      onClick={() => select(value)}
    >
      <span
        aria-hidden="true"
        className="size-3 shrink-0 rounded-full border"
        style={{ backgroundColor: option.hex }}
      />
      <span className="min-w-0">{option.label}</span>
      <span className="ms-auto size-4 shrink-0" aria-hidden="true">
        {pressed && <Check className="size-4" />}
      </span>
    </button>
  );

  return (
    <Popover
      open={openPanel !== null && !disabled}
      onOpenChange={(open) => setOpenPanel(open ? "swatches" : null)}
    >
      <PopoverTrigger
        ref={trigger}
        render={<Button type="button" variant="outline" size="icon-sm" />}
        id={id}
        aria-label={`${label}: ${display.label}`}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        disabled={disabled}
      >
        <span
          aria-hidden="true"
          className="size-4 rounded-sm border"
          style={{ backgroundColor: display.hex }}
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-(--available-height) w-max max-w-[min(18rem,var(--available-width))] min-w-[min(12.5rem,var(--available-width))] gap-0 overflow-y-auto p-1"
        finalFocus={trigger}
      >
        <PopoverHeader className="px-1.5 py-1">
          <PopoverTitle className="text-xs text-muted-foreground">
            {label}
          </PopoverTitle>
        </PopoverHeader>
        {row(
          "inherit",
          { label: inheritLabel, hex: inheritHex },
          current === undefined,
          undefined,
        )}
        <Separator className="-mx-1 my-1 data-horizontal:w-auto" />
        <div role="group" aria-label={`${label} swatches`}>
          {swatches.map((value) =>
            row(value, describe(value), current === value, value),
          )}
        </div>
        {children}
        <Separator className="-mx-1 my-1 data-horizontal:w-auto" />
        <Popover
          open={openPanel === "custom" && !disabled}
          onOpenChange={changeCustomOpen}
        >
          <PopoverTrigger
            type="button"
            className={cn(
              choiceRowClassName,
              "items-center gap-1.5 data-popup-open:bg-accent data-popup-open:text-accent-foreground",
            )}
            onKeyDown={(event) => {
              const direction = getComputedStyle(event.currentTarget).direction;
              const openKey = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
              if (event.key === openKey) {
                event.preventDefault();
                if (openPanel !== "custom") event.currentTarget.click();
              }
            }}
          >
            Custom color
            <ChevronRight
              aria-hidden="true"
              className="ms-auto size-4 shrink-0 rtl:rotate-180"
            />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            alignOffset={-4}
            side="inline-end"
            sideOffset={6}
            className="max-h-(--available-height) w-56 overflow-y-auto"
            initialFocus={(interaction) =>
              interaction === "touch" ? true : hexInput.current
            }
            finalFocus={() => openPanel === "swatches" && !disabled}
          >
            <PopoverTitle className="sr-only">Custom color</PopoverTitle>
            <FieldGroup className="shrink-0">
              <Field data-invalid={!validHex}>
                <FieldLabel htmlFor={`${id}-hex`}>Hex color</FieldLabel>
                <div className="flex items-center gap-2">
                  <Input
                    id={`${id}-picker`}
                    type="color"
                    aria-label="Color picker"
                    className="w-10 shrink-0 p-1"
                    value={customInput.picker.toLowerCase()}
                    onChange={(event) =>
                      editHex(canonicalPdfColor(event.currentTarget.value))
                    }
                  />
                  <Input
                    ref={hexInput}
                    id={`${id}-hex`}
                    type="text"
                    className="flex-1"
                    value={customInput.text}
                    autoCapitalize="off"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={!validHex}
                    aria-describedby={validHex ? undefined : `${id}-hex-error`}
                    onChange={(event) => editHex(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        applyHex();
                      }
                    }}
                  />
                </div>
                {!validHex && (
                  <FieldError id={`${id}-hex-error`}>
                    Enter # followed by six hex digits.
                  </FieldError>
                )}
              </Field>
            </FieldGroup>
            <Button
              type="button"
              size="sm"
              className="self-end"
              disabled={!validHex}
              onClick={applyHex}
            >
              Apply color
            </Button>
          </PopoverContent>
        </Popover>
      </PopoverContent>
    </Popover>
  );
}

/** Select one draft color without committing the enclosing form.
 * @param props Color role, current appearance, frozen defaults, validation, and draft callback.
 * @returns A swatch trigger and accessible named choices that close on selection.
 * @example <LayoutColorPicker id="heading" label="Section color" setting="headingColor" layout={layout} defaults={defaults} disabled={false} change={change} />
 */
export function LayoutColorPicker({
  id,
  label,
  setting,
  layout,
  defaults,
  disabled,
  error,
  change,
}: {
  id: string;
  label: string;
  setting: LayoutColorRole;
  layout: CareerResume["layout"];
  defaults: CareerResume["layout"];
  disabled: boolean;
  error?: string;
  change: (value: Color) => void;
}) {
  const selected = resolvedLayoutColor(layout, setting);
  const baseline = resolvedLayoutColor(defaults, setting);
  const automatic = resolvedLayoutColor(layout, setting, "template-default");
  const current = canonicalPdfColor(layout[setting] ?? "template-default");
  const reset = canonicalPdfColor(defaults[setting] ?? "template-default");
  const swatches = [
    ...new Set([...recommended[setting], current, reset]),
  ].filter((value) => !!pdfColorHex(value));
  const suggestLinkBlue =
    setting === "linkColor" &&
    resolvedLayoutColor(layout, "bodyColor").hex === pdfColorPresets.black.hex;
  const lowContrast =
    setting !== "iconColor" &&
    setting !== "dividerColor" &&
    selected.hex &&
    contrastAgainstWhite(selected.hex) < 4.5;
  const description = [
    `${id}-description`,
    ...(error ? [`${id}-error`] : []),
    ...(lowContrast ? [`${id}-contrast`] : []),
  ].join(" ");

  return (
    <Field
      data-preview-field={setting}
      data-disabled={disabled}
      data-invalid={!!error}
    >
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <ColorChoicePopover<Color>
          id={id}
          label={label}
          display={selected}
          inheritLabel={inheritLabels[setting] ?? "Automatic"}
          inheritHex={automatic.hex}
          current={current === "template-default" ? undefined : current}
          swatches={swatches}
          describe={(value) => resolvedLayoutColor(layout, setting, value)}
          customStart={
            selected.hex ?? automatic.hex ?? pdfColorPresets.black.hex
          }
          disabled={disabled}
          invalid={!!error}
          describedBy={description}
          onSelect={(value) => {
            const next = value ?? "template-default";
            if ((layout[setting] ?? "template-default") !== next) change(next);
          }}
        >
          {setting === "linkColor" && (
            <PopoverDescription className="px-1.5 py-1">
              Header contacts use Contact color.
            </PopoverDescription>
          )}
          {suggestLinkBlue && (
            <PopoverDescription className="px-1.5 py-1">
              Use Link blue for inline links over black text.
            </PopoverDescription>
          )}
        </ColorChoicePopover>
      </div>
      <FieldDescription id={`${id}-description`}>
        {selected.label}.
        {selected.label !== baseline.label && ` Default: ${baseline.label}.`}
        {disabled &&
          " Enable its related feature to use this color; the value is retained."}
      </FieldDescription>
      {lowContrast && (
        <Alert variant="attention" role="status" id={`${id}-contrast`}>
          <AlertDescription>
            Contrast is below 4.5:1 on the white PDF page.
          </AlertDescription>
        </Alert>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}
