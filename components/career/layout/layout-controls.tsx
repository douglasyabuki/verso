"use client";

import {
  AlignHorizontalSpaceBetween,
  type LucideIcon,
  Minus,
  Plus,
  RotateCcw,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type FontWeight,
  fontWeightDetails,
  fontWeights,
} from "@/types-and-constants/output";

const alignmentIcons: Record<string, LucideIcon> = {
  left: TextAlignStart,
  center: TextAlignCenter,
  right: TextAlignEnd,
  "space-between": AlignHorizontalSpaceBetween,
};
const glyphs: Record<string, Record<string, string>> = {
  sectionCasing: { original: "Aa", uppercase: "AA" },
  bulletMarker: { disc: "•", dash: "—", "hollow-circle": "○" },
  contactSeparator: { space: "a b", dot: "a · b", bar: "a | b" },
};

/** A compact visual for an option, or undefined to show its name. */
function optionVisual(key: string, option: string): ReactNode | undefined {
  if (key.endsWith("Alignment") && alignmentIcons[option]) {
    const Icon = alignmentIcons[option];
    return <Icon aria-hidden="true" />;
  }
  const glyph = glyphs[key]?.[option];
  return glyph && <span aria-hidden="true">{glyph}</span>;
}

/** Choose a PDF weight; an empty value inherits when the caller supplies that option. */
export function LayoutWeightSelect({
  id,
  label,
  value,
  inherit,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  label?: string;
  value: FontWeight | undefined;
  inherit?: string;
  invalid?: boolean;
  describedBy?: string;
  onChange: (weight: FontWeight | undefined) => void;
}) {
  return (
    <NativeSelect
      id={id}
      aria-label={label}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      className="w-full min-w-0"
      value={value ?? ""}
      onChange={(event) => {
        const weight = fontWeights.find((key) => key === event.target.value);
        if (weight || inherit) onChange(weight);
      }}
    >
      {(inherit || !value) && (
        <NativeSelectOption value="" disabled={!inherit}>
          {inherit ?? "Choose weight"}
        </NativeSelectOption>
      )}
      {fontWeights.map((weight) => (
        <NativeSelectOption value={weight} key={weight}>
          {fontWeightDetails[weight].label} ({fontWeightDetails[weight].css})
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

/** Choose one stored option, showing compact visuals with named tooltips where they fit.
 * @param props Setting key and label, options with readable names, the pressed value, and a change callback.
 * @returns A single-selection toggle group whose items are named "<label>: <option>".
 * @example <LayoutChoiceGroup id="weight" settingKey="nameWeight" label="Name weight" options={["regular"]} name={(o) => o} value="regular" onChange={set} />
 */
export function LayoutChoiceGroup({
  id,
  settingKey,
  label,
  options,
  name,
  value,
  describedBy,
  onChange,
}: {
  id: string;
  settingKey: string;
  label: string;
  options: readonly string[];
  name: (option: string) => string;
  value: string;
  describedBy?: string;
  onChange: (value: string) => void;
}) {
  return (
    <ToggleGroup
      multiple={false}
      aria-label={label}
      id={id}
      variant="outline"
      size="sm"
      aria-describedby={describedBy}
      value={[value]}
      onValueChange={(next) => next.length && onChange(next[0])}
      className="max-w-full flex-wrap"
    >
      {options.map((option) => {
        const visual = optionVisual(settingKey, option);
        return visual ? (
          <Tooltip key={option}>
            <TooltipTrigger
              render={
                <ToggleGroupItem
                  value={option}
                  aria-label={`${label}: ${name(option)}`}
                  className="min-w-9"
                />
              }
            >
              {visual}
            </TooltipTrigger>
            <TooltipContent>{name(option)}</TooltipContent>
          </Tooltip>
        ) : (
          <ToggleGroupItem
            key={option}
            value={option}
            aria-label={`${label}: ${name(option)}`}
          >
            {name(option)}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}

/** Parse typed text the way drafts store it: numbers when complete, text otherwise so validation can explain it. */
function parseNumber(text: string, automatic: boolean): unknown {
  if (!text.trim()) return automatic ? "template-default" : text;
  return !text.endsWith(".") && Number.isFinite(Number(text))
    ? Number(text)
    : text;
}

/** Edit one numeric setting with its unit, optional steppers, and an optional automatic value.
 * Typed text is kept as-is until it is a complete number, so invalid drafts stay visible.
 * @param props Field identity, accessible label, unit, current value, bounds, automatic value, optional stepper starting value from Auto, disabled state, and change callback.
 * @returns An input group; an empty input means the template's automatic value when one exists.
 * @example <LayoutNumberInput id="size" label="Name size" unit="pt" value={20} control={{ min: 14, max: 36, increment: 0.1 }} onChange={set} />
 */
export function LayoutNumberInput({
  id,
  label,
  unit,
  value,
  control,
  automatic,
  starting,
  placeholder: placeholderText,
  disabled = false,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  label: string;
  unit?: string;
  value: unknown;
  control?: { min: number; max: number; increment: number };
  /** What the template uses when no value is set (a number when it resolves to one); enables the Auto button. */
  automatic?: string | number;
  /** The custom value the steppers and arrow keys set from Auto. */
  starting?: number;
  /** Placeholder for an empty input, replacing the automatic value. */
  placeholder?: string;
  /** Block every edit while the setting has no effect. */
  disabled?: boolean;
  invalid: boolean;
  describedBy?: string;
  onChange: (value: unknown) => void;
}) {
  const isAuto = value === "template-default";
  const text = isAuto ? "" : String(value ?? "");
  const current =
    typeof value === "number"
      ? value
      : isAuto && typeof automatic === "number"
        ? automatic
        : text.trim() && Number.isFinite(Number(text))
          ? Number(text)
          : undefined;
  const offered = isAuto ? starting : undefined;
  const step = (direction: number) => {
    if (disabled || !control) return;
    if (current === undefined) {
      if (offered !== undefined) onChange(offered);
      return;
    }
    // Arithmetic precision only: typed decimals are never quantized.
    onChange(
      Math.min(
        control.max,
        Math.max(
          control.min,
          Number((current + direction * control.increment).toPrecision(14)),
        ),
      ),
    );
  };
  // Show what Auto produces; content-dependent spacing has no single number,
  // so its rule is explained by the caller's hint.
  const placeholder =
    placeholderText ??
    (automatic === undefined
      ? undefined
      : typeof automatic === "number"
        ? String(automatic)
        : "Varies");
  const stepFrom = current ?? offered;
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={text}
        onChange={(event) =>
          onChange(parseNumber(event.target.value, automatic !== undefined))
        }
        onKeyDown={(event) => {
          if (
            control &&
            (event.key === "ArrowUp" || event.key === "ArrowDown")
          ) {
            event.preventDefault();
            step(event.key === "ArrowUp" ? 1 : -1);
          }
        }}
      />
      <InputGroupAddon align="inline-end" className="shrink-0 gap-1">
        {unit && <InputGroupText aria-hidden="true">{unit}</InputGroupText>}
        {automatic !== undefined && (
          <InputGroupButton
            variant={isAuto ? "secondary" : "ghost"}
            disabled={disabled}
            aria-pressed={isAuto}
            aria-label={`Use automatic ${label}`}
            onClick={() => {
              if (!isAuto) onChange("template-default");
            }}
          >
            Auto
          </InputGroupButton>
        )}
        {control && (
          <>
            <Separator orientation="vertical" className="mx-0.5 h-4" />
            <InputGroupButton
              size="icon-xs"
              aria-label={`Decrease ${label}`}
              disabled={
                disabled || stepFrom === undefined || stepFrom <= control.min
              }
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => step(-1)}
            >
              <Minus />
            </InputGroupButton>
            <InputGroupButton
              size="icon-xs"
              aria-label={`Increase ${label}`}
              disabled={
                disabled ||
                stepFrom === undefined ||
                (current !== undefined && current >= control.max)
              }
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => step(1)}
            >
              <Plus />
            </InputGroupButton>
          </>
        )}
      </InputGroupAddon>
    </InputGroup>
  );
}

/** Restore one setting to its default; shown only while the setting differs.
 * @param props Setting label, readable default, and reset callback.
 * @returns An icon button whose name and tooltip state the default.
 * @example <LayoutFieldReset label="Name size" defaultText="20 pt" onReset={reset} />
 */
export function LayoutFieldReset({
  label,
  defaultText,
  onReset,
}: {
  label: string;
  defaultText: string;
  onReset: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="ms-auto text-muted-foreground"
            aria-label={`Reset ${label} to ${defaultText}`}
            onClick={onReset}
          />
        }
      >
        <RotateCcw aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>Default: {defaultText}</TooltipContent>
    </Tooltip>
  );
}

/** Mark a setting that differs from its default without adding text. */
export function ChangedMark() {
  return (
    <span
      aria-hidden="true"
      data-layout-changed=""
      className="size-1.5 shrink-0 rounded-full bg-primary"
    />
  );
}
