"use client";

import { ArrowDown, ArrowUp, FileText, Palette, Pencil, X } from "lucide-react";
import { useRef, useState } from "react";

import { LayoutFields, StyleSample } from "@/components/career/layout-editor";
import { libraryItemQuickActions } from "@/components/career/quick-actions";
import { CareerSectionIcon } from "@/components/content/career-section-icon";
import { CareerSectionIconPicker } from "@/components/content/career-section-icon-picker";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { QuickActionsMenu } from "@/components/ui/quick-actions";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  layoutAppearance,
  layoutFromPreset,
  sameAppearance,
  sameLayout,
  unboundEntryRules,
} from "@/lib/career/layout";
import {
  presetSchema,
  resumeLayoutSchema,
  starterSchema,
} from "@/lib/career/model";
import type { CareerDocument } from "@/types-and-constants/career";
import {
  BUILTIN_FIELDS,
  CAREER_FIELD_LABELS,
  SECTION_KINDS,
} from "@/types-and-constants/career";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";

type Navigate = (scope: string, values?: unknown) => void;
type Setup =
  CareerDocument["presets"][number] | CareerDocument["starters"][number];

/** Browse reusable configuration collections without opening an editing scope.
 * @param props Guarded destination navigation.
 * @returns Collection descriptions, icons, and Edit navigation actions.
 * @example <LibraryOverview navigate={navigate} />
 */
export function LibraryOverview({ navigate }: { navigate: Navigate }) {
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Reuse appearance or empty structure. To copy selected content and custom
        wording, use Duplicate resume from Resumes. Editing or deleting library
        items does not update existing resumes.
      </p>
      <div className="grid gap-4 @2xl:grid-cols-2">
        {(
          [
            [
              "presets",
              "Layout presets",
              "Reuse fonts, colors, spacing, and page settings.",
              Palette,
            ],
            [
              "starters",
              "Resume starters",
              "Create a resume with empty sections, field defaults, and layout.",
              FileText,
            ],
          ] as const
        ).map(([destination, label, description, Icon]) => (
          <Card key={destination} size="sm">
            <CardHeader>
              <CardTitle
                size="section"
                className="flex items-center gap-2 [&>svg]:size-5 [&>svg]:shrink-0"
              >
                <Icon aria-hidden="true" />
                {label}
              </CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button variant="outline" onClick={() => navigate(destination)}>
                <Pencil data-icon="inline-start" />
                Edit
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  );
}

/** Browse committed setups; deletion requires review and retains all copied resume settings. */
export function SetupLibrary({
  kind,
  document,
  navigate,
  commit,
  disabled,
  createResume,
  onUsePreset,
}: {
  createResume: (starterId?: string) => void;
  onUsePreset: (
    presetId: string,
    resumeId: string,
    complete: (error?: string) => void,
  ) => void;
  kind: "preset" | "starter";
  document: CareerDocument;
  navigate: Navigate;
  commit: (
    scope: string,
    value: unknown,
    reviewed: unknown,
  ) => Promise<boolean>;
  disabled: boolean;
}) {
  const [usingId, setUsingId] = useState<string | null>(null);
  const [resumeId, setResumeId] = useState("");
  const [useError, setUseError] = useState("");
  const [deleting, setDeleting] = useState<Setup | null>(null);
  const records = kind === "preset" ? document.presets : document.starters;
  const using = document.presets.find((item) => item.id === usingId);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {kind === "preset"
          ? "Reuse fonts, colors, spacing, page settings, and section entry arrangements. Loading opens an unsaved Layout draft."
          : "Create a resume with empty sections, field defaults, and layout. Use Duplicate resume to copy selected content and custom wording."}{" "}
        Editing or deleting library items does not update existing resumes.
      </p>
      {!records.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No saved {kind}s yet</EmptyTitle>
            <EmptyDescription>
              Create one here or capture it from a saved resume.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {records.map((item) => {
        const name = item.name || `Untitled ${kind}`;
        return (
          <Card size="sm" key={item.id} data-quick-actions-row>
            <CardHeader>
              <CardTitle className="wrap-anywhere">{name}</CardTitle>
              <CardDescription>
                {kind === "starter" &&
                "sections" in item &&
                Array.isArray(item.sections)
                  ? `${item.sections.length} empty sections / `
                  : ""}
                {item.layout.paper.toUpperCase()} / {item.layout.font}
              </CardDescription>
              <CardAction>
                <QuickActionsMenu
                  actions={libraryItemQuickActions(
                    kind,
                    records.length,
                    disabled,
                    {
                      edit: () => navigate(`${kind}/${item.id}`),
                      duplicate: () => {
                        const copy = {
                          ...structuredClone(item),
                          id: crypto.randomUUID(),
                          name: `${name} copy`.slice(0, 500),
                        };
                        navigate(`${kind}/${copy.id}`, copy);
                      },
                      delete: () => setDeleting(structuredClone(item)),
                    },
                  )}
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Actions for ${name}`}
                      disabled={disabled}
                    />
                  }
                />
              </CardAction>
            </CardHeader>
            <CardFooter className="mt-auto justify-end">
              <Button
                disabled={disabled}
                onClick={() => {
                  if (kind === "starter") createResume(item.id);
                  else {
                    setUsingId(item.id);
                    setResumeId("");
                    setUseError("");
                  }
                }}
              >
                {kind === "preset" ? "Apply preset" : "Create resume"}
              </Button>
            </CardFooter>
          </Card>
        );
      })}
      <Dialog
        open={usingId !== null}
        onOpenChange={(open) => {
          if (!open) setUsingId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply preset</DialogTitle>
            <DialogDescription>
              Apply appearance and entry arrangements to a resume’s Layout
              draft, then Save to keep it. Content and wording stay unchanged.
            </DialogDescription>
          </DialogHeader>
          {document.resumes.length ? (
            <Field>
              <FieldLabel htmlFor="preset-target">Resume</FieldLabel>
              <Select
                value={resumeId || null}
                onValueChange={(value) => setResumeId(value ?? "")}
                items={document.resumes.map((resume) => ({
                  value: resume.id,
                  label: resume.name || "Untitled resume",
                }))}
              >
                <SelectTrigger id="preset-target">
                  <SelectValue placeholder="Choose a resume" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {document.resumes.map((resume) => (
                      <SelectItem key={resume.id} value={resume.id}>
                        {resume.name || "Untitled resume"}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          ) : (
            <p className="text-sm text-muted-foreground">
              Create a resume before using a preset.
            </p>
          )}
          {using && (
            <UnboundRulesNote layout={using.layout} document={document} />
          )}
          {useError && <p role="alert">{useError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setUsingId(null)}>
              Cancel
            </Button>
            {document.resumes.length ? (
              <Button
                disabled={disabled || !resumeId || !using}
                onClick={() =>
                  using &&
                  onUsePreset(using.id, resumeId, (error) => {
                    if (error) setUseError(error);
                    else setUsingId(null);
                  })
                }
              >
                Apply to draft
              </Button>
            ) : (
              <Button
                onClick={() => {
                  setUsingId(null);
                  createResume();
                }}
              >
                Create resume
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!deleting}
        onOpenChange={(open) => !open && !disabled && setDeleting(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {kind}?</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Delete {deleting?.name || `Untitled ${kind}`}? Existing resumes
              keep their copied settings.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={disabled}
              onClick={() =>
                deleting &&
                void commit(`${kind}/${deleting.id}`, null, deleting).then(
                  (saved) => saved && setDeleting(null),
                )
              }
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Edit a named reusable setup as one recoverable form scope. */
export function SetupEditor({
  kind,
  values,
  onChange,
}: {
  kind: "preset" | "starter";
  values: unknown;
  onChange: (value: unknown) => void;
}) {
  const item = values as Setup;
  if (!item || typeof item !== "object" || !("layout" in item))
    return (
      <p>
        Deletion is pending. Save retries deletion; Cancel keeps the saved
        setup.
      </p>
    );
  const starter =
    kind === "starter" ? (item as CareerDocument["starters"][number]) : null;
  if (
    starter &&
    (!Array.isArray(starter.sections) ||
      starter.sections.some(
        (section) =>
          !section ||
          !SECTION_KINDS.includes(section.kind) ||
          typeof section.label !== "string" ||
          !Array.isArray(section.visibleFields),
      ))
  )
    return (
      <Field>
        <FieldLabel htmlFor="recovered-setup">
          Recovered setup (JSON)
        </FieldLabel>
        <Input
          id="recovered-setup"
          defaultValue={JSON.stringify(values)}
          onChange={(event) => {
            try {
              onChange(JSON.parse(event.target.value));
            } catch {}
          }}
        />
      </Field>
    );
  const sections = starter?.sections ?? [];
  const updateSections = (next: typeof sections) =>
    onChange({ ...item, sections: next });
  const parsed = (kind === "preset" ? presetSchema : starterSchema).safeParse(
    values,
  );
  return (
    <FieldGroup>
      <Field data-invalid={!item.name?.trim()}>
        <FieldLabel htmlFor="setup-name">
          {kind === "preset" ? "Preset name" : "Starter name"}
        </FieldLabel>
        <Input
          id="setup-name"
          maxLength={500}
          value={item.name}
          aria-invalid={!item.name?.trim()}
          onChange={(event) => onChange({ ...item, name: event.target.value })}
        />
      </Field>
      {starter && (
        <>
          <Field>
            <FieldLabel>
              <Checkbox
                checked={starter.summaryIncluded}
                onCheckedChange={(checked) =>
                  onChange({ ...item, summaryIncluded: !!checked })
                }
              />
              Include summary by default
            </FieldLabel>
          </Field>
          {sections.map((section, index) => (
            <Card size="sm" key={section.id}>
              <CardHeader variant="bar">
                <CardTitle className="flex items-center gap-2">
                  <CareerSectionIcon kind={section.kind} icon={section.icon} />
                  {section.label || "Empty section"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor={`starter-label-${section.id}`}>
                      Structural label
                    </FieldLabel>
                    <Input
                      id={`starter-label-${section.id}`}
                      value={section.label}
                      onChange={(event) =>
                        updateSections(
                          sections.map((row, i) =>
                            i === index
                              ? { ...row, label: event.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                  </Field>
                  {section.kind === "custom" && (
                    <CareerSectionIconPicker
                      description="This icon is copied to new empty sections. Save the starter to keep this choice."
                      value={section.icon}
                      onChange={(icon) =>
                        updateSections(
                          sections.map((row, i) =>
                            i === index ? { ...row, icon } : row,
                          ),
                        )
                      }
                    />
                  )}
                  <Field>
                    <FieldLabel>
                      <Checkbox
                        checked={!section.hidden}
                        onCheckedChange={(checked) =>
                          updateSections(
                            sections.map((row, i) =>
                              i === index ? { ...row, hidden: !checked } : row,
                            ),
                          )
                        }
                      />
                      Show section by default
                    </FieldLabel>
                  </Field>
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium">
                      Fields selected with new entries
                    </legend>
                    <FieldGroup>
                      {BUILTIN_FIELDS[section.kind].map((key) => (
                        <Field key={key}>
                          <FieldLabel>
                            <Checkbox
                              checked={section.visibleFields.includes(key)}
                              onCheckedChange={(checked) =>
                                updateSections(
                                  sections.map((row, i) =>
                                    i === index
                                      ? {
                                          ...row,
                                          visibleFields: checked
                                            ? [...row.visibleFields, key]
                                            : row.visibleFields.filter(
                                                (value) => value !== key,
                                              ),
                                        }
                                      : row,
                                  ),
                                )
                              }
                            />
                            {CAREER_FIELD_LABELS[key] ?? key}
                          </FieldLabel>
                        </Field>
                      ))}
                    </FieldGroup>
                  </fieldset>
                </FieldGroup>
              </CardContent>
              <CardFooter>
                <Button
                  variant="ghost"
                  aria-label={`Move ${section.label} up`}
                  disabled={index === 0}
                  onClick={() => {
                    const next = [...sections];
                    [next[index - 1], next[index]] = [
                      next[index],
                      next[index - 1],
                    ];
                    updateSections(next);
                  }}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  aria-label={`Move ${section.label} down`}
                  disabled={index === sections.length - 1}
                  onClick={() => {
                    const next = [...sections];
                    [next[index + 1], next[index]] = [
                      next[index],
                      next[index + 1],
                    ];
                    updateSections(next);
                  }}
                >
                  <ArrowDown />
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    updateSections(sections.filter((_, i) => i !== index))
                  }
                >
                  Remove section
                </Button>
              </CardFooter>
            </Card>
          ))}
          <Field>
            <FieldLabel htmlFor="add-starter-section">
              Add empty section
            </FieldLabel>
            <Select
              value={null}
              onValueChange={(kind) => {
                if (!kind) return;
                const key = kind as (typeof SECTION_KINDS)[number];
                updateSections([
                  ...sections,
                  {
                    id: crypto.randomUUID(),
                    kind: key,
                    icon: defaultSectionIcons[key],
                    label: key[0].toUpperCase() + key.slice(1),
                    hidden: false,
                    visibleFields: [...BUILTIN_FIELDS[key]],
                  },
                ]);
              }}
              disabled={sections.length >= 100}
            >
              <SelectTrigger id="add-starter-section">
                <SelectValue placeholder="Choose section kind" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SECTION_KINDS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      <CareerSectionIcon kind={kind} />
                      {kind[0].toUpperCase() + kind.slice(1)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </>
      )}
      <LayoutFields
        values={item.layout}
        onChange={(layout) => onChange({ ...item, layout })}
      />
      {!parsed.success && (
        <p role="alert" className="text-xs text-destructive">
          {parsed.error.issues.map((issue) => issue.message).join(" ")}
        </p>
      )}
    </FieldGroup>
  );
}

/** Name preset entry arrangements that no section of this workspace receives. */
function UnboundRulesNote({
  layout,
  document,
}: {
  layout: CareerDocument["presets"][number]["layout"];
  document: CareerDocument;
}) {
  const skipped = unboundEntryRules(layout, document.sections);
  if (!skipped.length) return null;
  return (
    <p className="text-sm text-muted-foreground">
      No section matches the entry arrangements for {skipped.join(", ")}, so
      they won’t load. Rename a section to match, or arrange it in Layout.
    </p>
  );
}

/** Apply a saved preset to a resume's Layout draft from a compact dialog.
 * @param props Committed presets, the current draft, editing safeguards, and guarded follow-up actions.
 * @returns A header trigger and a modal chooser; applying only changes the unsaved draft.
 * @example <LayoutPresetsDialog document={document} values={draft} dirty={dirty} disabled={saving} onApply={apply} onCapture={capture} onManage={manage} />
 */
export function LayoutPresetsDialog({
  document,
  values,
  dirty,
  disabled,
  onApply,
  onCapture,
  onManage,
}: {
  document: CareerDocument;
  values: unknown;
  dirty: boolean;
  disabled: boolean;
  onApply: (layout: unknown, name: string) => void;
  onCapture: () => void;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const capture = useRef<HTMLButtonElement>(null);
  const followUp = useRef<(() => void) | null>(null);
  // A Save or recovery review closes the dialog, matching the form's disabled fieldset.
  if (open && disabled) {
    setOpen(false);
    setSelected("");
  }
  const close = (next?: () => void) => {
    followUp.current = next ?? null;
    setOpen(false);
    setSelected("");
  };
  const item = document.presets.find((preset) => preset.id === selected);
  const parsed = resumeLayoutSchema.safeParse(values);
  const appearance = parsed.success
    ? layoutAppearance(parsed.data, document.sections)
    : null;
  const matching =
    appearance &&
    document.presets.find((preset) =>
      sameAppearance(preset.layout, appearance),
    );
  const next =
    item && parsed.success
      ? layoutFromPreset(item.layout, document.sections, parsed.data)
      : null;
  const unchanged = next !== null && sameLayout(next, values);
  const full = document.presets.length >= 100;
  const name = (preset: Setup) => preset.name || "Untitled preset";
  return (
    <Dialog
      open={open && !disabled}
      onOpenChange={(value) => {
        if (value) setOpen(true);
        else close();
      }}
      onOpenChangeComplete={(value) => {
        if (value) return;
        const action = followUp.current;
        followUp.current = null;
        action?.();
      }}
    >
      <DialogTrigger
        ref={trigger}
        disabled={disabled}
        render={<Button variant="outline" size="sm" className="shrink-0" />}
      >
        <Palette data-icon="inline-start" />
        Layout presets
      </DialogTrigger>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 data-[size=default]:max-w-md data-[size=default]:sm:max-w-md"
        initialFocus={document.presets.length ? chooser : capture}
        finalFocus={trigger}
      >
        <div className="flex shrink-0 items-start justify-between gap-2 border-b p-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <DialogTitle>Layout presets</DialogTitle>
            <DialogDescription>
              Apply a saved appearance to this resume’s unsaved layout.
            </DialogDescription>
          </div>
          <DialogCancel
            variant="ghost"
            size="icon-sm"
            aria-label="Close layout presets"
          >
            <X aria-hidden="true" />
          </DialogCancel>
        </div>
        <div
          data-preset-dialog-body=""
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
        >
          {document.presets.length ? (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="layout-preset">Layout preset</FieldLabel>
                <Select
                  items={document.presets.map((preset) => ({
                    value: preset.id,
                    label: name(preset),
                  }))}
                  value={selected || null}
                  onValueChange={(value) => setSelected(value ?? "")}
                >
                  <SelectTrigger id="layout-preset" ref={chooser}>
                    <SelectValue placeholder="Choose a preset" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {document.presets.map((preset) => (
                        <SelectItem key={preset.id} value={preset.id}>
                          {name(preset)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              {matching && !item && (
                <p className="text-sm text-muted-foreground">
                  Current layout matches {name(matching)}.
                </p>
              )}
              {item && (
                <>
                  <StyleSample values={item.layout} />
                  <div
                    id="layout-preset-notes"
                    className="flex flex-col gap-2 text-sm text-muted-foreground"
                  >
                    {!parsed.success ? (
                      <p>
                        Fix the invalid layout values before applying a preset.
                      </p>
                    ) : (
                      dirty &&
                      !unchanged && (
                        <p>
                          Applying replaces this draft’s layout settings,
                          including section arrangements, page breaks, and field
                          appearance. Per-entry arrangements, colors, and
                          weights are kept.
                        </p>
                      )
                    )}
                    <UnboundRulesNote
                      layout={item.layout}
                      document={document}
                    />
                    {unchanged && <p>Already matches the current draft.</p>}
                  </div>
                </>
              )}
            </FieldGroup>
          ) : (
            <Empty className="p-4">
              <EmptyHeader>
                <EmptyTitle>No layout presets yet</EmptyTitle>
                <EmptyDescription>
                  Save this resume’s layout to reuse it.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {full && (
            <p
              id="layout-preset-limit"
              className="text-sm text-muted-foreground"
            >
              Limit of 100 presets reached.
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap-reverse items-center justify-end gap-2 border-t bg-muted/50 p-4">
          <Button
            variant="ghost"
            className="me-auto"
            onClick={() => close(onManage)}
          >
            Manage presets
          </Button>
          <Button
            ref={capture}
            variant={document.presets.length ? "outline" : "default"}
            disabled={full}
            aria-describedby={full ? "layout-preset-limit" : undefined}
            onClick={() => close(onCapture)}
          >
            Save layout as preset
          </Button>
          {document.presets.length > 0 && (
            <Button
              disabled={!item || !next || unchanged}
              aria-describedby={item ? "layout-preset-notes" : undefined}
              onClick={() => {
                if (!item || !next || unchanged) return;
                onApply(next, name(item));
                close();
              }}
            >
              Apply to draft
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
