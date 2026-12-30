"use client";

import { cn } from "cn";
import {
  ArrowUpDown,
  Check,
  CircleAlert,
  CircleSlash,
  ClipboardList,
  FileX2,
  Minus,
  Pencil,
  Plus,
} from "lucide-react";
import { type ReactNode, useId } from "react";

import { WordingValue } from "@/components/career/career-impact-review";
import { MarkedWording } from "@/components/career/marked-wording";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import type { ProposalImport } from "@/hooks/review/use-proposal-import";
import { sameScope } from "@/lib/career/commit";
import type {
  ContentEffect,
  ContentEffectItem,
} from "@/lib/career/content-proposal";
import { compareWording } from "@/lib/career/resume-comparison";
import type {
  LayoutConsequences,
  ProposalEdit,
  ProposalRow,
} from "@/lib/career/review-proposal";
import { splitLocation } from "@/lib/career/review-proposal-groups";
import { type RichText, sameWording } from "@/lib/career/wording";
import {
  type FontWeight,
  fontWeightDetails,
} from "@/types-and-constants/output";

const statuses = {
  manual: {
    label: "Manual recommendation",
    icon: ClipboardList,
    variant: "outline",
  },
  malformed: {
    label: "Invalid edit",
    icon: CircleAlert,
    variant: "destructive",
  },
  outside: {
    label: "Outside this review",
    icon: CircleSlash,
    variant: "outline",
  },
  mismatch: {
    label: "Does not match original review",
    icon: FileX2,
    variant: "attention",
  },
  stale: { label: "Stale", icon: CircleAlert, variant: "attention" },
  applied: { label: "Already applied", icon: Check, variant: "success" },
  local: { label: "Edited in your draft", icon: Pencil, variant: "attention" },
} as const;

const layoutKinds: Record<string, string> = {
  setLayout: "Setting",
  addOverride: "New custom style",
  changeOverride: "Change custom style",
  removeOverride: "Remove custom style",
  replaceArrangement: "Replace arrangement",
};

const sources = { custom: "Custom", inherited: "Inherited" };

/** Name the kind of change; only inclusion and movement carry an icon. */
function KindBadge({ edit: { area, operation } }: { edit: ProposalEdit }) {
  if (operation === "include")
    return (
      <Badge variant="success">
        <Plus aria-hidden="true" data-icon="inline-start" />
        Include
      </Badge>
    );
  if (operation === "exclude")
    return (
      <Badge variant="outline">
        <Minus aria-hidden="true" data-icon="inline-start" />
        Exclude
      </Badge>
    );
  if (operation === "move")
    return (
      <Badge variant="secondary">
        <ArrowUpDown aria-hidden="true" data-icon="inline-start" />
        Move
      </Badge>
    );
  const label =
    operation === "useCareerWording"
      ? "Career wording"
      : Object.hasOwn(layoutKinds, operation)
        ? layoutKinds[operation]
        : operation === "customize" || operation === "replace"
          ? { Wording: "Reword", "Career details": "Shared edit" }[area]
          : undefined;
  return (
    <Badge variant="outline" layout="wrap">
      {label ?? operation}
    </Badge>
  );
}

type Version = { value: RichText; note?: string };
type Versions = {
  /** False when the values are only the agent's own quotes. */
  verified: boolean;
  original?: Version;
  /** Left out when a draft edit already replaces inherited wording. */
  current?: Version;
  draft?: Version;
  proposed: Version;
};

/** Write an unverified value from the file as text. */
const quotedValue = (value: ProposalEdit["before"]): string =>
  typeof value === "string"
    ? value
    : value === null
      ? "Unknown"
      : typeof value === "boolean"
        ? value
          ? "Included"
          : "Excluded"
        : JSON.stringify(value);

/** Read the values a row compares, leaving out an original that is still current. */
function rowVersions(row: ProposalRow, edit: ProposalEdit): Versions {
  const { career, selection, saved, draft, proposed } = row;
  if (career)
    return {
      verified: true,
      ...(!sameWording(career.original, career.saved) && {
        original: { value: career.original },
      }),
      current: { value: career.saved },
      ...(career.draft !== undefined && { draft: { value: career.draft } }),
      proposed: { value: career.proposed },
    };
  if (selection)
    return {
      verified: true,
      ...(selection.saved !== undefined &&
        selection.saved !== selection.original && {
          original: { value: selection.original },
        }),
      current: { value: selection.saved ?? selection.original },
      ...(selection.draft !== undefined && {
        draft: { value: selection.draft },
      }),
      proposed: { value: selection.proposed },
    };
  const before = edit.before as RichText;
  if (saved && proposed)
    return {
      verified: true,
      ...((!sameWording(before, saved.value) ||
        (edit.beforeSource && edit.beforeSource !== saved.source)) && {
        original: {
          value: before,
          note: edit.beforeSource && sources[edit.beforeSource],
        },
      }),
      ...(!(draft && saved.source === "inherited") && {
        current: { value: saved.value, note: sources[saved.source] },
      }),
      ...(draft && {
        draft: { value: draft.value, note: sources[draft.source] },
      }),
      proposed: { value: proposed.value, note: sources[proposed.source] },
    };
  return {
    verified: false,
    current: { value: quotedValue(edit.before) },
    proposed: { value: quotedValue(edit.after) },
  };
}

function VersionBlock({
  label,
  version: { value, note },
  language,
  className,
  children,
}: {
  label: string;
  version: Version;
  language?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn("flex min-w-0 flex-col gap-1 rounded-lg p-3", className)}
    >
      <dt className="text-xs font-medium text-muted-foreground">
        {label}
        {note && <span className="font-normal"> · {note}</span>}
      </dt>
      <dd lang={language} className="wrap-anywhere whitespace-pre-wrap">
        {children ??
          (value === "" && note === sources.custom ? (
            <em>Intentional blank</em>
          ) : (
            <WordingValue value={value} />
          ))}
      </dd>
    </div>
  );
}

/** Set the proposed value against the current one, with older evidence below. */
function VersionComparison({
  versions: { verified, original, current, draft, proposed },
  language,
}: {
  versions: Versions;
  /** Set for wording, so changed words can be marked. */
  language?: string;
}) {
  const base = (current ?? draft)?.value;
  const marks =
    language &&
    typeof base === "string" &&
    typeof proposed.value === "string" &&
    base !== proposed.value
      ? compareWording([base, proposed.value], language)
      : undefined;
  const draftBlock = draft && (
    <VersionBlock
      label="Your draft"
      version={draft}
      language={language}
      className="border border-dashed"
    />
  );
  return (
    <dl className="grid grid-cols-1 gap-2 @xl/proposal:grid-cols-2">
      {current ? (
        <VersionBlock
          label={verified ? "Current" : "Quoted by your AI"}
          version={current}
          language={language}
          className="bg-muted/50 text-muted-foreground"
        />
      ) : (
        draftBlock
      )}
      <VersionBlock
        label="Proposed"
        version={proposed}
        language={language}
        className="border border-input"
      >
        {marks && (
          <MarkedWording value={proposed.value as string} parts={marks[1]} />
        )}
      </VersionBlock>
      {current && draftBlock}
      {original && (
        <VersionBlock
          label="In the original review"
          version={original}
          language={language}
          className="border border-dashed text-muted-foreground"
        />
      )}
    </dl>
  );
}

function EffectItem({ item }: { item: ContentEffectItem }) {
  return (
    <>
      {item.removed ? <s>{item.label}</s> : item.label}
      {item.value && (
        <span className="text-muted-foreground"> · {item.value}</span>
      )}
      {item.removed && " · Left out by another selected suggestion"}
    </>
  );
}

function InclusionEffects({
  section,
  effects,
}: {
  section: boolean;
  effects: ContentEffect[];
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-s-2 border-s-status-active p-3 wrap-anywhere">
      <h5 className="text-xs font-medium text-muted-foreground">
        {section ? "Entries this section will restore" : "This will add"}
      </h5>
      {effects.length === 0 && <p>No entries will be restored.</p>}
      <ul className="flex flex-col gap-3">
        {effects.map((effect) => (
          <li key={effect.id} className="flex flex-col gap-1">
            <p className="font-medium">
              <EffectItem item={effect} />
            </p>
            {!effect.removed &&
              effect.groups.map((group) => (
                <div key={group.label}>
                  <p className="text-xs text-muted-foreground">{group.label}</p>
                  <ul className="list-disc ps-5">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <EffectItem item={item} />
                        {!item.removed && Boolean(item.details?.length) && (
                          <ul className="list-disc ps-5">
                            {item.details?.map((detail) => (
                              <li key={detail.id}>
                                <EffectItem item={detail} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Describe an inclusion or exclusion by its outcome rather than as two values. */
function InclusionChange({
  row,
  edit,
  name,
  effects,
}: {
  row: ProposalRow;
  edit: ProposalEdit;
  name: string;
  effects?: ContentEffect[];
}) {
  const { verified, original, current, draft } = rowVersions(row, edit);
  const evidence = [
    verified &&
      row.status !== "eligible" &&
      `Current: ${current?.value as string}`,
    draft && `Your draft: ${draft.value as string}`,
    original && `In the original review: ${original.value as string}`,
  ].filter(Boolean);
  return (
    <>
      {edit.operation === "exclude" ? (
        <p className="rounded-lg border border-dashed bg-muted/50 p-3 wrap-anywhere text-muted-foreground">
          <s>{name}</s> will be left out of this resume. Career details keep it.
        </p>
      ) : (
        row.change &&
        effects && (
          <InclusionEffects
            section={
              !edit.target.entryId &&
              Boolean(edit.target.sectionId) &&
              !edit.target.fieldId
            }
            effects={effects}
          />
        )
      )}
      {evidence.length > 0 && (
        <p className="text-muted-foreground">{evidence.join(" · ")}</p>
      )}
    </>
  );
}

const properties = {
  size: "Size",
  weight: "Weight",
  color: "Color",
  align: "Alignment",
} as const;

/** Write a printed value for people. */
function printedValue(
  property: keyof typeof properties,
  value: string | number,
): string {
  if (property === "size") return `${value} pt`;
  if (property === "weight")
    return fontWeightDetails[value as FontWeight]?.label ?? String(value);
  if (property === "align")
    return (
      { start: "Left", center: "Center", end: "Right" }[value] ?? String(value)
    );
  return String(value);
}

/** Longest list of printed parts shown in full. */
const PART_LIMIT = 8;
const partList = (parts: readonly string[]) =>
  [
    ...parts.slice(0, PART_LIMIT),
    ...(parts.length > PART_LIMIT ? [`${parts.length - PART_LIMIT} more`] : []),
  ].join(", ");

/** Show where a Layout change applies, what it prints differently, and what keeps its style. */
function LayoutEffects({
  consequences: { scope, changes, keeps, replaces },
}: {
  consequences: LayoutConsequences;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-s-2 border-s-status-active p-3 wrap-anywhere">
      <p>
        <span className="font-medium">Applies to</span> · {scope}
      </p>
      {changes.length > 0 && (
        <ul className="flex flex-col gap-1">
          {changes.map(({ property, before, after, elements }) => (
            <li key={`${property}/${before}/${after}`}>
              {properties[property]} {printedValue(property, before)} →{" "}
              {printedValue(property, after)}
              <span className="text-muted-foreground">
                {" "}
                · {partList(elements)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {keeps.length > 0 && (
        <p>
          <span className="font-medium">Keeps its own style</span>
          <span className="text-muted-foreground"> · {partList(keeps)}</span>
        </p>
      )}
      {replaces && <p className="font-medium">{replaces}</p>}
    </div>
  );
}

/** Explain which layout test rendered a change, without claiming more than it shows. */
function testNote({
  pages,
  others,
}: NonNullable<ProposalRow["tested"]>): string {
  const count = `${pages} ${pages === 1 ? "page" : "pages"}`;
  return others
    ? `Verso rendered this together with ${others} other ${others === 1 ? "change" : "changes"}: ${count}.`
    : `Verso rendered this change on its own: ${count}.`;
}

/** Name what a confirmation accepts. */
function confirmationLabel({ edit, layout, proposed }: ProposalRow): string {
  if (layout?.key === "arrangements")
    return "Confirm replacing this arrangement";
  const replacing = layout
    ? edit?.operation === "changeOverride"
    : proposed?.source === "custom";
  return `Confirm ${replacing ? "replacing" : "removing"} this ${layout ? "custom style" : "override"}`;
}

/** Show one suggestion: what changes, why, and whether it is selected.
 * @param props Classified row, its import, and whether another Career details editor blocks it.
 * @returns A card whose title toggles the selection when the suggestion can be staged.
 * @example <ProposalCard row={row} proposals={proposals} busy={false} />
 */
export function ProposalCard({
  row,
  proposals,
  busy,
  blockedBy,
}: {
  row: ProposalRow;
  proposals: ProposalImport;
  busy: boolean;
  /** ID of the message explaining why the suggestion cannot be selected yet. */
  blockedBy?: string;
}) {
  const id = useId();
  const { batch, selected, selectable, confirmed, language } = proposals;
  const { edit } = row;
  const { path, name } = splitLocation(row.location);
  const isSelected = selected.includes(row.index);
  const satisfiedBy = batch?.satisfied.get(row.index);
  const issue = isSelected && batch?.issues.get(row.index);
  const status = row.status === "eligible" ? null : statuses[row.status];
  const canToggle = (row.status === "eligible" && !satisfiedBy) || isSelected;
  const title = (
    <>
      {path && (
        <span className="block text-xs font-normal text-muted-foreground">
          {path}
          <span className="sr-only"> › </span>
        </span>
      )}
      <span className="block">{name}</span>
    </>
  );
  return (
    <Card
      size="sm"
      role="region"
      aria-labelledby={`${id}-title`}
      // Cards keep their height in the scrolling panel.
      className={cn(
        "@container/proposal shrink-0",
        isSelected && "ring-primary",
      )}
    >
      <CardHeader
        variant="bar"
        className={cn("flex items-start gap-3", isSelected && "bg-accent")}
      >
        {canToggle && (
          <Checkbox
            id={`${id}-select`}
            className="mt-0.5"
            aria-labelledby={`${id}-action ${id}-title`}
            aria-describedby={blockedBy}
            disabled={
              busy ||
              (!isSelected &&
                (!proposals.languageReady ||
                  !selectable(row) ||
                  Boolean(blockedBy)))
            }
            checked={isSelected}
            onCheckedChange={(checked) => proposals.select(row, checked)}
          />
        )}
        <span id={`${id}-action`} hidden>
          Select suggestion
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <h4
            id={`${id}-title`}
            className="min-w-0 flex-1 basis-48 text-sm leading-snug font-medium wrap-anywhere"
          >
            {canToggle ? (
              <label htmlFor={`${id}-select`} className="block">
                {title}
              </label>
            ) : (
              title
            )}
          </h4>
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {edit && <KindBadge edit={edit} />}
            {row.consequences && (
              <Badge variant={row.tested ? "secondary" : "outline"}>
                {row.tested ? "Tested" : "Not tested"}
              </Badge>
            )}
            {status && (
              <Badge variant={status.variant} layout="wrap">
                <status.icon aria-hidden="true" data-icon="inline-start" />
                {status.label}
              </Badge>
            )}
            {satisfiedBy && (
              <Badge variant="outline" layout="wrap">
                <Check aria-hidden="true" data-icon="inline-start" />
                Satisfied by {satisfiedBy.owner} approval
              </Badge>
            )}
            {row.target && !row.target.row.included && (
              <Badge variant="outline">
                <CircleAlert aria-hidden="true" data-icon="inline-start" />
                Excluded from PDF
              </Badge>
            )}
            {row.target?.row.owner === "resume" && (
              <Badge variant="outline">Resume-wide</Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3">
        {row.message && <p className="wrap-anywhere">{row.message}</p>}
        {satisfiedBy && (
          <p className="wrap-anywhere">
            Including {satisfiedBy.label} already restores this selection.
          </p>
        )}
        {issue && (
          <p role="alert" className="wrap-anywhere text-destructive">
            {issue}
          </p>
        )}
        {edit &&
          (edit.operation === "include" || edit.operation === "exclude" ? (
            <InclusionChange
              row={row}
              edit={edit}
              name={name}
              effects={batch?.effects.get(row.index)}
            />
          ) : (
            <VersionComparison
              versions={rowVersions(row, edit)}
              language={row.proposed || row.career ? language : undefined}
            />
          ))}
        {row.consequences && <LayoutEffects consequences={row.consequences} />}
        {row.tested && (
          <p className="text-muted-foreground">{testNote(row.tested)}</p>
        )}
        {edit && row.status === "manual" && edit.target.settingKey && (
          <p className="text-xs wrap-anywhere text-muted-foreground">
            {[edit.target.settingKey, edit.target.unit]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        {edit &&
          [
            ["Problem", edit.problem],
            ["Improvement", edit.improvement],
            ["Why", edit.reason],
            ["Your AI on the current style", edit.effective],
            ["Your AI on custom styles", edit.overrides],
          ].map(
            ([label, text]) =>
              text && (
                <p key={label} className="wrap-anywhere text-muted-foreground">
                  <span className="font-medium">{label}</span> · {text}
                </p>
              ),
          )}
        {row.confirmation && (
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-confirm`}
              disabled={busy}
              checked={sameScope(row.confirmation, confirmed[row.index])}
              onCheckedChange={(checked) => proposals.confirm(row, checked)}
            />
            <FieldLabel htmlFor={`${id}-confirm`}>
              {confirmationLabel(row)}
            </FieldLabel>
          </Field>
        )}
      </CardContent>
    </Card>
  );
}
