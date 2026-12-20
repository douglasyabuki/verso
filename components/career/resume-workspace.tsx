"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Languages,
  LayoutDashboard,
  ListOrdered,
  Palette,
  Pencil,
  RotateCcw,
} from "lucide-react";
import {
  type ReactElement,
  type ReactNode,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  CareerRichField,
  CareerTextField,
  contentLanguageName,
} from "@/components/career/career-fields";
import { StyleSample } from "@/components/career/layout-editor";
import { resumeQuickActions } from "@/components/career/quick-actions";
import { CareerSectionIcon } from "@/components/content/career-section-icon";
import { EntrySearch } from "@/components/content/entry-search";
import { LinkIcon } from "@/components/content/link-icon";
import { SortableItemLayout } from "@/components/editor/sortable-item-layout";
import { SortableList, SortableRow } from "@/components/editor/sortable-list";
import { ContentStatusBadge } from "@/components/shared/semantic-badges/content-status-badge";
import { WordingSourceBadge } from "@/components/shared/semantic-badges/wording-source-badge";
import { AnimatedListItem } from "@/components/ui/animated-list";
import { Badge } from "@/components/ui/badge";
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DisclosureChevron,
  DisclosureGuide,
  DisclosureLabel,
  disclosureTriggerClassName,
} from "@/components/ui/disclosure";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { QuickActionsMenu } from "@/components/ui/quick-actions";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ResumeColorPicker } from "@/components/variants/resume-color-picker";
import { useListEntrance } from "@/hooks/use-list-entrance";
import { setEvidenceDetail } from "@/lib/career/evidence-details";
import { resolveLinkIcon } from "@/lib/career/link-icons";
import { certificationArchived } from "@/lib/career/model";
import { HAN_FORM_LABELS } from "@/lib/career/output-text";
import {
  automaticHanForms,
  resumeUsesHanForms,
} from "@/lib/career/render-input";
import {
  copyResume,
  createResume,
  currentRoleLabel,
  effectiveResume,
  resolveResumeWording,
  type ResumeContent,
  type ResumeFieldOwner,
  resumeWordingGroups,
  type ResumeWordingRow,
  updateEntryChoices,
} from "@/lib/career/resumes";
import {
  detailsForNewEntries,
  prepareStarterResume,
  starterMappings,
} from "@/lib/career/starters";
import {
  CAREER_TERMS,
  detailRowLabel,
  EVIDENCE_TERMS,
  linkRowLabel,
  sectionFieldLabel,
} from "@/lib/career/terminology";
import { type RichText, wordingText } from "@/lib/career/wording";
import { errorMessage } from "@/lib/error-message";
import { reorderVisible } from "@/lib/ordering";
import type { LivePreview } from "@/stores/output/live-preview";
import type {
  CareerDocument,
  CareerEntry,
  CareerResume,
} from "@/types-and-constants/career";
import {
  EVIDENCE_DETAIL_KEYS,
  EVIDENCE_DETAIL_LABELS,
  type EvidenceDetailKey,
} from "@/types-and-constants/career";
import {
  CAREER_FIELD_LABELS,
  CURRENT_ROLE_LABEL,
  CURRENT_ROLE_WORDING,
  HAN_FORM_SETTINGS,
} from "@/types-and-constants/career";
import type { SectionIconId } from "@/types-and-constants/section-icons";

type ResumeIdentity = {
  name: string;
  color?: CareerResume["color"];
  hanForms?: CareerResume["hanForms"];
};

export function ResumeIdentityFields({
  values,
  onChange,
  document,
  resume,
}: {
  values: ResumeIdentity;
  onChange: (values: ResumeIdentity) => void;
  /** Saved workspace and resume, which decide whether Han forms apply. Omitted
   * while creating a resume, where Han forms keep their automatic default. */
  document?: CareerDocument;
  resume?: CareerResume;
}) {
  const hanFormsId = useId();
  const hanFormsApply = useMemo(
    () => Boolean(document && resume && resumeUsesHanForms(document, resume)),
    [document, resume],
  );
  // A restored draft can hold a choice the saved resume does not need.
  const showHanForms =
    hanFormsApply || (values.hanForms ?? "automatic") !== "automatic";
  return (
    <FieldGroup>
      <CareerTextField
        label="Resume name"
        maxLength={500}
        value={values.name}
        onChange={(name) => onChange({ ...values, name })}
      />
      <ResumeColorPicker
        value={values.color ?? "indigo"}
        onChange={(color) => onChange({ ...values, color })}
      />
      {resume && showHanForms && (
        <Field>
          <FieldLabel htmlFor={hanFormsId}>Han forms</FieldLabel>
          <NativeSelect
            id={hanFormsId}
            data-issue-field="hanForms"
            value={values.hanForms ?? "automatic"}
            onChange={(event) =>
              onChange({
                ...values,
                hanForms: event.target.value as CareerResume["hanForms"],
              })
            }
          >
            {HAN_FORM_SETTINGS.map((form) => (
              <NativeSelectOption key={form} value={form}>
                {form === "automatic"
                  ? `Automatic (${automaticHanForms(resume.language)})`
                  : HAN_FORM_LABELS[form]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription>
            Which regional glyphs Chinese characters use in this resume&apos;s
            PDF. Automatic follows the language tag {resume.language}.
          </FieldDescription>
        </Field>
      )}
    </FieldGroup>
  );
}

export function ResumeManager({
  document,
  saving,
  navigate,
  commit,
  createRequested,
  onCreateHandled,
  children,
  guard,
  getResume,
  getDocument,
  saveStarter,
  useLayoutForBlankResumes,
}: {
  getDocument: () => CareerDocument;
  saveStarter: (resume: CareerResume) => void;
  /** Review a resume's saved layout as the workspace default for new blank resumes. */
  useLayoutForBlankResumes?: (resume: CareerResume) => void;
  getResume: (id: string) => CareerResume | undefined;
  guard: (action: () => void) => void;
  children: (actions: ResumeActions) => ReactNode;
  document: CareerDocument;
  saving: boolean;
  navigate: (destination: string) => void;
  commit: (
    scope: string,
    value: unknown,
    after: string,
    reviewed?: CareerResume,
  ) => Promise<boolean>;
  createRequested: boolean;
  onCreateHandled: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [source, setSource] = useState<CareerResume | null>(null);
  const [deleting, setDeleting] = useState<CareerResume | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<CareerResume["color"]>("indigo");
  const [language, setLanguage] = useState("");
  const [starterId, setStarterId] = useState("");
  const [creationMode, setCreationMode] = useState<"blank" | "starter">(
    "blank",
  );
  const [mapping, setMapping] = useState<string[]>([]);
  const hasStarters = document.starters.length > 0;
  const fromStarter =
    !source && creationMode === "starter" && (hasStarters || starterId !== "");
  const starter = document.starters.find((item) => item.id === starterId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const open = creating || createRequested || Boolean(source);
  const languages = document.languages.filter(
    (item) => item.active && item.tag !== source?.language,
  );
  const selectedLanguage = language || languages[0]?.tag || "";
  const startBlank = () => {
    setStarterId("");
    setCreationMode("blank");
    setMapping([]);
    setError("");
  };
  const close = () => {
    startBlank();
    setCreating(false);
    onCreateHandled();
    setSource(null);
    setLanguage("");
    setName("");
    setColor("indigo");
  };
  const save = async () => {
    setBusy(true);
    try {
      const currentDocument = getDocument();
      const currentStarter = currentDocument.starters.find(
        (item) => item.id === starterId,
      );
      if (
        !currentDocument.languages.some(
          (item) => item.active && item.tag === selectedLanguage,
        ) ||
        !languages.some((item) => item.tag === selectedLanguage)
      )
        throw new Error("Choose an active destination language.");
      if (fromStarter && !currentStarter)
        throw new Error(
          "Choose an available starter before creating this resume.",
        );
      const prepared =
        fromStarter && currentStarter
          ? prepareStarterResume(
              currentDocument,
              currentStarter,
              mapping,
              selectedLanguage,
            )
          : null;
      const resume = prepared
        ? { ...prepared.resume, name, color }
        : source
          ? copyResume(source, selectedLanguage)
          : { ...createResume(currentDocument, selectedLanguage), name, color };
      await commit(
        prepared ? `starter-create/${resume.id}` : `resume/${resume.id}`,
        prepared ? { ...prepared, resume } : resume,
        `resume-content/${resume.id}`,
      );
      close();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const actions: ResumeActions = {
    saving,
    saveStarter,
    useLayoutForBlankResumes,
    edit: (resume) => navigate(`resume-details/${resume.id}`),
    compare: (resume) => {
      if (getDocument().resumes.length < 2 || !getResume(resume.id)) return;
      navigate(`resume-compare/${resume.id}`);
    },
    create: (requestedStarterId?: string) =>
      guard(() => {
        const latest = getDocument();
        const chosen = latest.starters.find(
          (item) => item.id === requestedStarterId,
        );
        setCreationMode(requestedStarterId ? "starter" : "blank");
        setStarterId(requestedStarterId ?? "");
        setMapping(chosen ? starterMappings(latest, chosen) : []);
        setCreating(true);
        setError("");
      }),
    duplicate: (resume) =>
      guard(() => {
        const current = getResume(resume.id);
        if (!current) return;
        const copy = copyResume(current);
        void commit(`resume/${copy.id}`, copy, `resume-overview/${copy.id}`);
      }),
    copy: (resume) =>
      guard(() => {
        const current = getResume(resume.id);
        if (!current) return;
        setSource(current);
        setLanguage("");
        setError("");
      }),
    delete: (resume) =>
      guard(() => {
        const current = getResume(resume.id);
        if (!current) return;
        setDeleting(structuredClone(current));
        setError("");
      }),
  };
  return (
    <>
      {children(actions)}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!value && !busy) close();
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {source ? "Create copy in another language" : "Create resume"}
            </DialogTitle>
            <DialogDescription>
              {source
                ? "The copy uses destination career wording. Missing wording remains missing; source customizations are not copied."
                : hasStarters
                  ? "Start blank or copy a starter’s empty structure and layout. Select optional content after creation."
                  : "Select optional content after creation."}
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={busy} className="flex flex-col gap-4">
            {!source && (
              <ResumeIdentityFields
                values={{ name, color }}
                onChange={(value) => {
                  setName(value.name);
                  setColor(value.color);
                }}
              />
            )}
            <Field>
              <FieldLabel htmlFor="new-resume-language">
                Content language
              </FieldLabel>
              <Select
                items={languages.map((item) => ({
                  value: item.tag,
                  label: contentLanguageName(item.tag),
                }))}
                value={selectedLanguage}
                onValueChange={(value) => {
                  if (value) setLanguage(value);
                }}
              >
                <SelectTrigger id="new-resume-language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {languages.map((item) => (
                      <SelectItem key={item.tag} value={item.tag}>
                        <Languages />
                        {contentLanguageName(item.tag)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            {!source && hasStarters && (
              <FieldGroup>
                <Field>
                  <FieldLabel>Start with</FieldLabel>
                  <ToggleGroup
                    multiple={false}
                    value={[creationMode]}
                    onValueChange={(values) => {
                      const mode = values[0];
                      if (mode === "blank") startBlank();
                      if (mode === "starter") setCreationMode(mode);
                    }}
                    aria-label="Resume starting point"
                  >
                    <ToggleGroupItem value="blank">
                      Blank resume
                    </ToggleGroupItem>
                    <ToggleGroupItem value="starter">
                      From starter
                    </ToggleGroupItem>
                  </ToggleGroup>
                </Field>
                {fromStarter && (
                  <>
                    <Field>
                      <FieldLabel htmlFor="new-resume-starter">
                        Starter
                      </FieldLabel>
                      <Select
                        items={document.starters.map((item) => ({
                          value: item.id,
                          label: item.name || "Untitled starter",
                        }))}
                        value={starterId || null}
                        onValueChange={(value) => {
                          const chosen = document.starters.find(
                            (item) => item.id === value,
                          );
                          setStarterId(chosen?.id ?? "");
                          setMapping(
                            chosen ? starterMappings(document, chosen) : [],
                          );
                        }}
                      >
                        <SelectTrigger id="new-resume-starter">
                          <SelectValue placeholder="Choose a starter" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {document.starters.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name || "Untitled starter"}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    {starter && (
                      <>
                        <StyleSample values={starter.layout} />
                        <p className="text-xs text-muted-foreground">
                          Summary:{" "}
                          {starter.summaryIncluded ? "included" : "hidden"}.
                          Section order and field defaults:
                        </p>
                        <ol className="flex list-decimal flex-col gap-1 ps-5 text-sm">
                          {starter.sections.map((section) => (
                            <li key={section.id}>
                              {section.label} /{" "}
                              {section.hidden ? "Hidden" : "Visible"} /{" "}
                              {section.visibleFields
                                .map((key) => CAREER_FIELD_LABELS[key])
                                .join(", ") || "No optional fields"}
                            </li>
                          ))}
                        </ol>
                        <p className="text-xs text-muted-foreground">
                          Review the Career sections to reuse or create. No
                          entries or wording are copied. Custom headings need
                          career wording before PDF output.
                        </p>
                        {starter.sections.map((definition, index) => (
                          <Field key={definition.id}>
                            <FieldLabel htmlFor={`starter-mapping-${index}`}>
                              {definition.label}
                            </FieldLabel>
                            <Select
                              items={[
                                { value: "new", label: "Create empty section" },
                                ...document.sections
                                  .filter(
                                    (section) =>
                                      !section.archived &&
                                      section.kind === definition.kind,
                                  )
                                  .map((section) => ({
                                    value: section.id,
                                    label: section.name || section.kind,
                                  })),
                              ]}
                              value={mapping[index] || null}
                              onValueChange={(value) =>
                                setMapping(
                                  mapping.map((prior, i) =>
                                    i === index ? (value ?? "") : prior,
                                  ),
                                )
                              }
                            >
                              <SelectTrigger id={`starter-mapping-${index}`}>
                                <SelectValue placeholder="Choose a section" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  <SelectItem value="new">
                                    Create empty section
                                  </SelectItem>
                                  {document.sections
                                    .filter(
                                      (section) =>
                                        !section.archived &&
                                        section.kind === definition.kind,
                                    )
                                    .map((section) => (
                                      <SelectItem
                                        key={section.id}
                                        value={section.id}
                                      >
                                        {section.name || section.kind}
                                      </SelectItem>
                                    ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </Field>
                        ))}
                      </>
                    )}
                    <Button
                      variant="ghost"
                      className="self-start"
                      onClick={() => {
                        close();
                        navigate("starters");
                      }}
                    >
                      Manage starters
                    </Button>
                  </>
                )}
              </FieldGroup>
            )}
            {fromStarter && starterId && !starter && (
              <div className="flex flex-col items-start gap-2">
                <p role="alert">
                  {hasStarters
                    ? "This starter is unavailable. Choose another starter or start blank."
                    : "This starter is unavailable. You can start blank."}
                </p>
                {!hasStarters && (
                  <Button variant="outline" onClick={startBlank}>
                    Start blank
                  </Button>
                )}
              </div>
            )}
            {source && (
              <p className="text-xs text-muted-foreground">
                Compatible layout is copied. Font metrics and line wrapping can
                differ by language; identical appearance is not guaranteed. The
                copy uses career wording in the new language; add any missing
                headings in its Wording before creating a PDF.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
          </fieldset>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={
                busy ||
                !selectedLanguage ||
                document.resumes.length >= 120 ||
                (fromStarter && (!starter || mapping.some((value) => !value)))
              }
              onClick={() => void save()}
            >
              {busy ? "Creating…" : "Create resume"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(value) => {
          if (!value && !busy) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete resume?</DialogTitle>
            <DialogDescription>
              Delete {deleting?.name || "Untitled resume"} ({deleting?.language}
              )? Shared career content and recoverable drafts are retained.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert">{error}</p>}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (!deleting) return;
                if (
                  JSON.stringify(
                    document.resumes.find((item) => item.id === deleting.id),
                  ) !== JSON.stringify(deleting)
                ) {
                  setError(
                    "This resume changed. Close this dialog and review it before deleting.",
                  );
                  return;
                }
                setBusy(true);
                void commit(`resume/${deleting.id}`, null, "resumes", deleting)
                  .then((saved) => {
                    if (saved) setDeleting(null);
                  })
                  .finally(() => setBusy(false));
              }}
            >
              Delete resume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CareerResumeCollection({
  document,
  navigate,
  actions,
}: {
  document: CareerDocument;
  navigate: (destination: string) => void;
  actions: ResumeActions;
}) {
  const list = useRef<HTMLDivElement>(null);
  useListEntrance({
    getElements: () => [
      ...(list.current?.querySelectorAll<HTMLElement>(
        ":scope > [data-list-id]",
      ) ?? []),
    ],
    contextKey: "resume-collection",
  });
  return (
    <div
      role="region"
      aria-label="Resume collection"
      className="flex flex-col gap-5"
    >
      {!document.resumes.length && (
        <Empty>
          <EmptyHeader>
            <FileText />
            <EmptyTitle>No resumes yet</EmptyTitle>
            <EmptyDescription>
              Create an independent resume, then select content from Career
              details.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <div ref={list} className="grid gap-4 @2xl:grid-cols-2">
        {document.resumes.map((resume) => (
          <Card
            key={resume.id}
            data-list-id={resume.id}
            data-quick-actions-row
            size="sm"
            onPointerEnter={finishEntrance}
            onFocusCapture={finishEntrance}
          >
            <CardHeader>
              <CardTitle
                size="section"
                className="flex min-w-0 items-center gap-2"
              >
                <FileText
                  aria-hidden="true"
                  className="resume-color size-4 shrink-0 text-(--resume-color)"
                  data-resume-color={resume.color ?? "indigo"}
                />
                <span className="truncate">
                  {resume.name || "Untitled resume"}
                </span>
              </CardTitle>
              <CardDescription>
                {contentLanguageName(resume.language)} ·{" "}
                {effectiveResume(document, resume).selection.reduce(
                  (total, section) => total + section.entryIds.length,
                  0,
                )}{" "}
                selected entries
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">
                Shared career details · independent content, wording, and
                appearance
              </p>
            </CardContent>
            <CardFooter className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => navigate(`resume-overview/${resume.id}`)}
              >
                <FileText data-icon="inline-start" />
                Open resume
              </Button>
              <ResumeActionsMenu
                document={document}
                resume={resume}
                actions={actions}
              />
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  );
}

export type ResumeActions = {
  saving: boolean;
  create: (starterId?: string) => void;
  edit: (resume: CareerResume) => void;
  compare: (resume: CareerResume) => void;
  duplicate: (resume: CareerResume) => void;
  copy: (resume: CareerResume) => void;
  delete: (resume: CareerResume) => void;
  saveStarter?: (resume: CareerResume) => void;
  useLayoutForBlankResumes?: (resume: CareerResume) => void;
};

/** Resume "…" menu; Delete is grouped last after a divider.
 * @param props Document, resume, actions, an optional trigger element, and whether the resume's properties are already open, which omits their action.
 * @returns The resume actions menu.
 * @example <ResumeActionsMenu document={document} resume={resume} actions={actions} />
 */
export function ResumeActionsMenu({
  document,
  resume,
  actions,
  trigger,
  editing = false,
}: {
  document: CareerDocument;
  resume: CareerResume;
  actions: ResumeActions;
  trigger?: ReactElement;
  editing?: boolean;
}) {
  return (
    <QuickActionsMenu
      actions={resumeQuickActions(document, resume, actions).filter(
        (action) => !(editing && action.key === "edit"),
      )}
      trigger={
        trigger ?? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${resume.name || "Untitled resume"}`}
          />
        )
      }
    />
  );
}

/** Present route-controlled resume tabs while leaving dirty navigation with the workspace owner. */
export function ResumeViewTabs({
  resume,
  destination,
  saving,
  navigate,
  children,
}: {
  resume?: CareerResume;
  destination: string;
  saving: boolean;
  navigate: (destination: string) => void;
  children: ReactNode;
}) {
  if (!resume) return children;
  if (destination === `resume-details/${resume.id}`) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <Button
          variant="ghost"
          className="self-start"
          disabled={saving}
          onClick={() => navigate(`resume-overview/${resume.id}`)}
        >
          <ArrowLeft aria-hidden="true" data-icon="inline-start" />
          Back to overview
        </Button>
        {children}
      </div>
    );
  }
  const views = [
    ["resume-overview", "Overview", LayoutDashboard],
    ["resume-content", "Content & order", ListOrdered],
    ["resume-wording", "Wording", Languages],
    ["resume-layout", "Layout", Palette],
  ] as const;
  const active = views.some(
    ([prefix]) => destination === `${prefix}/${resume.id}`,
  )
    ? destination
    : null;
  return (
    <Tabs
      value={active}
      onValueChange={(value) => {
        if (typeof value === "string") navigate(value);
      }}
      className="min-w-0 gap-6"
    >
      <div className="max-w-full overflow-x-auto px-1 pt-1 pb-2">
        <TabsList variant="line" aria-label="Resume views">
          {views.map(([prefix, label, Icon]) => (
            <TabsTrigger
              key={prefix}
              value={`${prefix}/${resume.id}`}
              disabled={saving}
            >
              <Icon aria-hidden="true" data-icon="inline-start" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {active ? (
        <TabsContent value={active} className="min-w-0">
          {children}
        </TabsContent>
      ) : (
        children
      )}
    </Tabs>
  );
}

export function ResumeOverview({
  document,
  resume,
}: {
  document: CareerDocument;
  resume: CareerResume;
}) {
  const content = effectiveResume(document, resume);
  const sections = content.selection.filter((section) => !section.hidden);
  const entryCount = sections.reduce(
    (total, section) =>
      total +
      section.entryIds.filter((id) => !section.hiddenEntryIds?.includes(id))
        .length,
    0,
  );
  return (
    <Card>
      <CardHeader variant="bar">
        <CardTitle size="section">Resume overview</CardTitle>
        <CardDescription>
          {contentLanguageName(resume.language)} · Independent content and
          wording
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt>Name</dt>
          <dd className="wrap-anywhere">{resume.name || "Untitled resume"}</dd>
          <dt>Language</dt>
          <dd>{contentLanguageName(resume.language)}</dd>
          <dt>Selected sections</dt>
          <dd>{sections.length}</dd>
          <dt>Selected entries</dt>
          <dd>{entryCount}</dd>
        </dl>
      </CardContent>
    </Card>
  );
}

type Choice = {
  id: string;
  label: string;
  /** Decorative marker shown before the label, such as a link platform icon. */
  icon?: ReactNode;
  value?: string;
  archived?: boolean;
  children?: ReactNode;
  issue?: string;
};

function EvidenceDetails({
  label,
  hidden,
  onChange,
}: {
  label: string;
  hidden: Partial<Record<EvidenceDetailKey, true>> | undefined;
  onChange: (key: EvidenceDetailKey, included: boolean) => void;
}) {
  const id = useId();
  return (
    <Collapsible>
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className={disclosureTriggerClassName}
          />
        }
      >
        <DisclosureChevron />
        <DisclosureLabel>
          Details to show<span className="sr-only"> for {label}</span>
        </DisclosureLabel>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <DisclosureGuide>
          <FieldSet className="gap-2">
            <FieldLegend className="sr-only">
              Details to show for {label}
            </FieldLegend>
            {EVIDENCE_DETAIL_KEYS.map((key) => (
              <Field key={key} orientation="horizontal">
                <Checkbox
                  id={`${id}-${key}`}
                  checked={!hidden?.[key]}
                  onCheckedChange={(checked) => onChange(key, checked === true)}
                />
                <FieldLabel htmlFor={`${id}-${key}`}>
                  {EVIDENCE_DETAIL_LABELS[key]}
                </FieldLabel>
              </Field>
            ))}
          </FieldSet>
        </DisclosureGuide>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Choices({
  label,
  scope,
  items,
  selected,
  onChange,
  revision,
  query = "",
  disabled = false,
  onDraggingChange,
}: {
  label: string;
  scope: string;
  items: Choice[];
  selected: string[];
  onChange: (ids: string[]) => void;
  revision: object;
  query?: string;
  disabled?: boolean;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const available = items.filter(
    (item) =>
      !query ||
      `${item.label} ${item.value ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const visibleIds = selected.filter((id) =>
    available.some((item) => item.id === id),
  );
  const ordered = [
    ...visibleIds.map((id) => available.find((item) => item.id === id)!),
    ...available.filter((item) => !selected.includes(item.id)),
  ];
  const content = (item: Choice, handle?: ReactNode, buttons?: ReactNode) => (
    <SortableItemLayout dragHandle={handle}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <label className="flex min-w-0 flex-1 items-start gap-2">
          <Checkbox
            className="mt-1.5"
            aria-label={`Include ${item.label}`}
            data-preview-field={item.id}
            aria-describedby={
              item.issue ? `selection-issue-${item.id}` : undefined
            }
            checked={selected.includes(item.id)}
            disabled={
              disabled || (item.archived && !selected.includes(item.id))
            }
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? [...selected, item.id]
                  : selected.filter((id) => id !== item.id),
              )
            }
          />
          <span className="min-w-0 pt-1 text-sm leading-5 wrap-anywhere">
            {item.icon && (
              <span className="me-1.5 inline-flex size-3.5 align-[-2px] text-muted-foreground">
                {item.icon}
              </span>
            )}
            {item.label}
            {item.issue && (
              <span
                id={`selection-issue-${item.id}`}
                className="block text-destructive"
              >
                {item.issue}
              </span>
            )}
            {item.archived && (
              <ContentStatusBadge state="archived" className="ms-2" />
            )}
            <span className="block text-xs text-muted-foreground">
              {selected.includes(item.id) ? "Included" : "Excluded"}
              {item.value !== undefined && ` · ${item.value || "Empty"}`}
            </span>
          </span>
        </label>
        {buttons}
      </div>
      {item.children}
    </SortableItemLayout>
  );
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3">
      <legend className="mb-3 text-sm font-medium">{label}</legend>
      {ordered.length === 0 ? (
        <Empty className="flex-none items-start border px-3 py-3 text-start">
          <EmptyDescription>
            {items.length > 0 && query
              ? `No ${label.toLowerCase()} match this search.`
              : `No ${label.toLowerCase()} available.`}
          </EmptyDescription>
        </Empty>
      ) : (
        <SortableList
          onDraggingChange={onDraggingChange}
          scope={`resume:${scope}`}
          revision={revision}
          contextKey={query}
          items={visibleIds.map((id) => ({
            id,
            label: items.find((item) => item.id === id)!.label,
          }))}
          onReorder={(source, target) => {
            const next = [...selected];
            reorderVisible(next, visibleIds, source, target, (id) => id);
            onChange(next);
          }}
        >
          <div className="flex flex-col gap-3">
            {ordered.map((item) =>
              selected.includes(item.id) ? (
                <SortableRow
                  key={item.id}
                  id={item.id}
                  label={item.label}
                  surface="standard"
                  className="rounded-lg border py-3"
                >
                  {({ dragHandle, orderButtons }) =>
                    content(item, dragHandle, orderButtons)
                  }
                </SortableRow>
              ) : (
                <div key={item.id} className="rounded-lg border py-3">
                  {content(item)}
                </div>
              ),
            )}
          </div>
        </SortableList>
      )}
    </fieldset>
  );
}

export function ResumeContentEditor({
  document,
  resume,
  values,
  onChange,
  preview,
  focusRequest,
}: {
  document: CareerDocument;
  resume: CareerResume;
  values: ResumeContent;
  onChange: (value: ResumeContent) => void;
  preview?: LivePreview;
  focusRequest?: { fieldId: string } | null;
}) {
  const outputIssues = useSyncExternalStore(
    preview?.subscribeIssues ?? noopSubscribe,
    preview?.getIssues ?? emptyIssues,
    emptyIssues,
  );
  const selectionIssue = (id: string) =>
    outputIssues.find(
      (issue) =>
        issue.target?.destination.startsWith("resume-content/") &&
        issue.target.fieldId === id,
    )?.message;
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [revealed, setRevealed] = useState(focusRequest);
  if (revealed !== focusRequest) {
    setRevealed(focusRequest);
    if (focusRequest) {
      setQuery("");
      setOpened({});
    }
  }
  const target = focusRequest?.fieldId;
  const entryMatches = (entry: CareerEntry) =>
    [...entry.fields, ...entry.achievements, ...entry.links].some(
      (item) => item.id === target,
    );
  const [showArchived, setShowArchived] = useState(false);
  const effective = effectiveResume(document, { ...resume, ...values });
  const wording = (id: string, shared: Record<string, RichText>) =>
    wordingText(resolveResumeWording(resume, id, shared));
  const ongoingLabel = currentRoleLabel(resume);
  /** Attached tests or certificates, described by their shared certification. */
  const evidenceChoices = (
    entry: CareerEntry,
    config: CareerResume["selection"][number] | undefined,
  ): Choice[] =>
    (entry.evidence ?? []).map((item, index) => {
      const record = document.sections
        .flatMap((section) => section.entries)
        .find((candidate) => candidate.id === item.entryId);
      const value = (key: string) => {
        const field = record?.fields.find((other) => other.key === key);
        if (!field) return "";
        return field.type === "text"
          ? wording(field.id, field.wording)
          : field.fact;
      };
      const label = record
        ? record.name || value("title") || `${EVIDENCE_TERMS.item} ${index + 1}`
        : "Unavailable certification";
      return {
        id: item.id,
        issue: selectionIssue(item.id),
        label,
        value: [value("organization"), value("score")]
          .filter(Boolean)
          .join(" · "),
        archived:
          item.archived || certificationArchived(document, item.entryId),
        children: config?.evidenceIds?.includes(item.id) &&
          !config.hidden &&
          !config.hiddenEntryIds?.includes(entry.id) && (
            <EvidenceDetails
              label={label}
              hidden={config.hiddenEvidenceDetails?.[item.id]}
              onChange={(key, included) =>
                changeSection(config.sectionId, (current) =>
                  setEvidenceDetail(current, item.id, key, included),
                )
              }
            />
          ),
      };
    });
  const changeSection = (
    id: string,
    update: (
      value: CareerResume["selection"][number],
    ) => CareerResume["selection"][number],
  ) => {
    const current = values.selection.find(
      (section) => section.sectionId === id,
    ) ?? {
      sectionId: id,
      entryIds: [],
      fieldIds: [],
      achievementIds: [],
      linkIds: [],
      hidden: true,
    };
    const changed = update(current);
    onChange({
      ...values,
      selection: values.selection.some((section) => section.sectionId === id)
        ? values.selection.map((section) =>
            section.sectionId === id ? changed : section,
          )
        : [...values.selection, changed],
    });
  };
  const contacts: Choice[] = [
    ...document.profile.fields
      .filter((field) => field.key !== "fullName")
      .map((field) => ({
        id: field.id,
        label: `Profile · ${field.key}`,
        value:
          field.type === "text" ? wording(field.id, field.wording) : field.fact,
      })),
    ...document.profile.links.map((link, index) => {
      const row = linkRowLabel(link, index, wording(link.id, link.label));
      return {
        id: link.id,
        label: `Profile link · ${row.title}`,
        icon: <LinkIcon type={resolveLinkIcon(link)} className="size-3.5" />,
        value: row.detail,
        archived: link.archived,
      };
    }),
  ];
  return (
    <div className="flex flex-col gap-5">
      {values.selection.some((section) => section.fieldDefaults) && (
        <p className="text-xs text-muted-foreground">
          Starter structure is ready. Select entries below; copied field
          defaults apply to new selections. All choices remain independent.
        </p>
      )}
      <Card>
        <CardHeader variant="bar">
          <CardTitle size="section">Profile</CardTitle>
          <CardDescription>
            Full name is required by the template. Choose and order optional
            contacts. Facts are edited in Career details.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm">
            Full name · Required ·{" "}
            {wording(
              document.profile.fields.find((field) => field.key === "fullName")!
                .id,
              document.profile.fields.find((field) => field.key === "fullName")!
                .wording,
            ) || "Empty"}
          </p>
          <Choices
            onDraggingChange={preview?.setSorting}
            label="Contact details"
            scope={`${resume.id}:contacts`}
            items={contacts.filter(
              (item) =>
                !item.archived || effective.profileSelection!.includes(item.id),
            )}
            selected={effective.profileSelection!}
            revision={document}
            onChange={(profileSelection) =>
              onChange({ ...values, profileSelection })
            }
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader variant="bar">
          <CardTitle size="section">Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <label className="flex items-start gap-2">
            <Checkbox
              aria-label="Include summary"
              checked={effective.summaryIncluded}
              onCheckedChange={(summaryIncluded) =>
                onChange({
                  ...values,
                  summaryIncluded: Boolean(summaryIncluded),
                })
              }
            />
            <span className="text-sm">
              Include summary ·{" "}
              {wording(document.summary.id, document.summary.wording) ||
                "Empty"}
            </span>
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader variant="bar">
          <CardTitle size="section">Find resume content</CardTitle>
          <CardDescription>
            Choose what this resume prints. Change placement in Layout and
            customize the wording in Wording.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EntrySearch
            query={query}
            onQuery={setQuery}
            showArchived={showArchived}
            onArchived={setShowArchived}
            count={
              document.sections
                .flatMap((item) => item.entries)
                .filter(
                  (item) =>
                    (!item.archived || showArchived) &&
                    item.name.toLowerCase().includes(query.toLowerCase()),
                ).length
            }
            total={document.sections.reduce(
              (total, section) => total + section.entries.length,
              0,
            )}
          />
        </CardContent>
      </Card>
      <Choices
        onDraggingChange={preview?.setSorting}
        label="Sections"
        scope={`${resume.id}:sections`}
        selected={effective.selection.map((item) => item.sectionId)}
        revision={document}
        onChange={(ids) => {
          const order = [
            ...ids,
            ...values.selection
              .map((item) => item.sectionId)
              .filter((id) => !ids.includes(id)),
          ];
          onChange({
            ...values,
            selection: order.map((sectionId) => ({
              ...(values.selection.find(
                (item) => item.sectionId === sectionId,
              ) ?? {
                sectionId,
                entryIds: [],
                achievementIds: [],
                fieldIds: [],
                linkIds: [],
              }),
              hidden: !ids.includes(sectionId),
            })),
          });
        }}
        items={document.sections
          .filter(
            (section) =>
              !section.archived ||
              values.selection.some((item) => item.sectionId === section.id),
          )
          .map((section) => {
            const configured = values.selection.find(
              (item) => item.sectionId === section.id,
            );
            const sectionVisible = configured && !configured.hidden;
            const selectedIds =
              configured?.entryIds.filter(
                (id) => !configured.hiddenEntryIds?.includes(id),
              ) ?? [];
            return {
              id: section.id,
              issue: selectionIssue(section.id),
              label: section.name || section.kind,
              archived: section.archived,
              children: (
                <Collapsible
                  open={
                    opened[section.id] ?? section.entries.some(entryMatches)
                  }
                  onOpenChange={(open) =>
                    setOpened({ ...opened, [section.id]: open })
                  }
                >
                  <CollapsibleTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="sm"
                        className={disclosureTriggerClassName}
                      />
                    }
                  >
                    <DisclosureChevron />
                    <CareerSectionIcon
                      kind={section.kind}
                      icon={section.icon}
                    />
                    <DisclosureLabel>
                      {section.name || section.kind} entries
                    </DisclosureLabel>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <DisclosureGuide>
                      <Choices
                        onDraggingChange={preview?.setSorting}
                        label="Entries"
                        scope={`${resume.id}:${section.id}:entries`}
                        disabled={!sectionVisible}
                        revision={document}
                        query={query}
                        selected={selectedIds}
                        onChange={(ids) =>
                          changeSection(section.id, (current) => {
                            const entryIds = [
                              ...ids,
                              ...current.entryIds.filter(
                                (id) => !ids.includes(id),
                              ),
                            ];
                            return {
                              ...current,
                              ...detailsForNewEntries(
                                section,
                                current,
                                ids,
                                document.sections,
                              ),
                              entryIds,
                              hiddenEntryIds: entryIds.filter(
                                (id) => !ids.includes(id),
                              ),
                            };
                          })
                        }
                        items={section.entries
                          .filter(
                            (entry) =>
                              !entry.archived ||
                              showArchived ||
                              configured?.entryIds.includes(entry.id),
                          )
                          .map((entry) => {
                            const terms = CAREER_TERMS[section.kind];
                            const ongoing =
                              section.kind === "experience" && entry.ongoing;
                            const fieldValue = (
                              field: CareerEntry["fields"][number],
                            ) =>
                              ongoing && field.key === "end"
                                ? ongoingLabel
                                : field.type === "text"
                                  ? wording(field.id, field.wording)
                                  : field.fact;
                            const details = (
                              [
                                "fieldIds",
                                ...(section.kind === "languages" ||
                                entry.evidence?.length
                                  ? (["evidenceIds"] as const)
                                  : []),
                                "achievementIds",
                                "linkIds",
                              ] as const
                            ).map((key) => {
                              const records: Choice[] =
                                key === "fieldIds"
                                  ? entry.fields.map((field) => ({
                                      id: field.id,
                                      issue: selectionIssue(field.id),
                                      label:
                                        ongoing && field.key === "end"
                                          ? CURRENT_ROLE_LABEL
                                          : sectionFieldLabel(
                                              field.key,
                                              section.kind,
                                            ),
                                      value: fieldValue(field),
                                    }))
                                  : key === "evidenceIds"
                                    ? evidenceChoices(entry, configured)
                                    : key === "achievementIds"
                                      ? entry.achievements.map(
                                          (item, index) => {
                                            const text = wording(
                                              item.id,
                                              item.wording,
                                            );
                                            const row = detailRowLabel(
                                              section.kind,
                                              item,
                                              index,
                                              text,
                                            );
                                            return {
                                              id: item.id,
                                              issue: selectionIssue(item.id),
                                              label: row.title,
                                              value: row.detail || text,
                                              archived: item.archived,
                                            };
                                          },
                                        )
                                      : entry.links.map((item, index) => {
                                          const row = linkRowLabel(
                                            item,
                                            index,
                                            wording(item.id, item.label),
                                          );
                                          return {
                                            id: item.id,
                                            issue: selectionIssue(item.id),
                                            label: row.title,
                                            value: row.detail,
                                            archived: item.archived,
                                          };
                                        });
                              const dormant =
                                section.kind === "languages" &&
                                !configured?.languageItemsExplicit &&
                                (key === "achievementIds" || key === "linkIds");
                              const chosen = dormant
                                ? []
                                : (configured?.[key] ?? []);
                              return {
                                key,
                                ownIds: new Set(records.map((item) => item.id)),
                                items: records.filter(
                                  (item) =>
                                    !item.archived || chosen.includes(item.id),
                                ),
                                chosen,
                              };
                            });
                            const shownCount = details.reduce(
                              (total, detail) => total + detail.items.length,
                              0,
                            );
                            const includedCount = details.reduce(
                              (total, detail) =>
                                total +
                                detail.items.filter((item) =>
                                  detail.chosen.includes(item.id),
                                ).length,
                              0,
                            );
                            return {
                              id: entry.id,
                              label:
                                entry.name ||
                                wordingText(
                                  entry.fields.find((field) =>
                                    ["title", "degree"].includes(field.key),
                                  )?.wording[resume.language] ?? "",
                                ) ||
                                "Untitled entry",
                              archived: entry.archived || section.archived,
                              value: entry.fields
                                .map((field) =>
                                  ongoing &&
                                  field.key === "end" &&
                                  !configured?.fieldIds.includes(field.id)
                                    ? ""
                                    : fieldValue(field),
                                )
                                .filter(Boolean)
                                .join(" · "),
                              children: configured?.entryIds.includes(
                                entry.id,
                              ) ? (
                                <Collapsible
                                  open={opened[entry.id] ?? entryMatches(entry)}
                                  onOpenChange={(open) =>
                                    setOpened({ ...opened, [entry.id]: open })
                                  }
                                >
                                  <CollapsibleTrigger
                                    render={
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className={disclosureTriggerClassName}
                                      />
                                    }
                                  >
                                    <DisclosureChevron />
                                    <DisclosureLabel>
                                      {section.kind === "languages"
                                        ? "Fields, tests, details, and links"
                                        : `Fields, ${terms.details.toLowerCase()}, and links`}
                                    </DisclosureLabel>
                                    <span className="ms-auto shrink-0 text-xs font-normal text-muted-foreground">
                                      {includedCount} of {shownCount} included
                                    </span>
                                  </CollapsibleTrigger>
                                  <CollapsibleContent>
                                    <DisclosureGuide className="flex flex-col gap-4">
                                      {details.map(
                                        ({ key, ownIds, items, chosen }) => (
                                          <Choices
                                            onDraggingChange={
                                              preview?.setSorting
                                            }
                                            key={key}
                                            label={
                                              key === "fieldIds"
                                                ? "Fields"
                                                : key === "evidenceIds"
                                                  ? EVIDENCE_TERMS.group
                                                  : key === "achievementIds"
                                                    ? terms.details
                                                    : terms.links
                                            }
                                            scope={`${resume.id}:${entry.id}:${key}`}
                                            revision={document}
                                            disabled={
                                              !selectedIds.includes(entry.id)
                                            }
                                            items={items}
                                            selected={chosen.filter((id) =>
                                              ownIds.has(id),
                                            )}
                                            onChange={(ids) =>
                                              changeSection(
                                                section.id,
                                                (current) =>
                                                  updateEntryChoices(
                                                    current,
                                                    section.kind,
                                                    key,
                                                    ownIds,
                                                    ids,
                                                  ),
                                              )
                                            }
                                          />
                                        ),
                                      )}
                                    </DisclosureGuide>
                                  </CollapsibleContent>
                                </Collapsible>
                              ) : undefined,
                            };
                          })}
                      />
                    </DisclosureGuide>
                  </CollapsibleContent>
                </Collapsible>
              ),
            };
          })}
      />
    </div>
  );
}

function ResumeFieldIcon({
  owner,
  icon,
}: {
  owner: ResumeFieldOwner;
  icon?: SectionIconId;
}) {
  return (
    <span aria-hidden="true" className="flex h-lh shrink-0 items-center">
      {owner === "resume" ? (
        <FileText className="size-4 shrink-0" />
      ) : (
        <CareerSectionIcon
          kind={owner}
          icon={icon}
          className="size-4 shrink-0"
        />
      )}
    </span>
  );
}

/** Finish a row's entrance once the pointer or focus reaches it. */
function finishEntrance(event: { currentTarget: HTMLElement }) {
  event.currentTarget
    .getAnimations()
    .forEach((animation) => animation.finish());
}

function WordingList({
  contextKey,
  children,
}: {
  contextKey: string;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);

  useListEntrance({
    getElements: () => [
      ...(list.current?.querySelectorAll<HTMLElement>(
        ":scope > [data-list-id]",
      ) ?? []),
    ],
    contextKey,
  });

  return (
    <div ref={list} className="flex min-w-0 flex-col gap-3">
      {children}
    </div>
  );
}

const noPreviewIssues: ReturnType<LivePreview["getIssues"]> = [];
const emptyIssues = () => noPreviewIssues;
const noopSubscribe = () => () => {};

function WordingRow({
  row,
  resumeId,
  language,
  values,
  onChange,
  surface,
  error,
  required = false,
}: {
  required?: boolean;
  row: ResumeWordingRow;
  resumeId: string;
  language: string;
  values: CareerResume["overrides"];
  onChange: (value: CareerResume["overrides"]) => void;
  surface: "standard" | "nested";
  error?: string;
}) {
  const custom = Object.hasOwn(values, row.id);
  const caption = row.groupId === "credential-captions";
  const currentRole = row.id === CURRENT_ROLE_WORDING;
  const shared = wordingText(row.shared);
  const errorId = `resume-wording-error-${row.id}`;
  return (
    <AnimatedListItem
      itemId={row.id}
      data-list-id={row.id}
      surface={surface}
      id={`resume-wording-${resumeId}-${row.id}`}
      tabIndex={-1}
      role="group"
      aria-label={row.label}
      className={cn(
        "flex flex-col gap-2 rounded-xl p-3",
        surface === "standard" && "border text-card-foreground shadow-sm",
      )}
      onPointerEnter={finishEntrance}
      onFocusCapture={finishEntrance}
    >
      {!currentRole && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 text-xs font-medium wrap-anywhere text-muted-foreground">
            {row.shortLabel}
          </span>
          {row.archived && <ContentStatusBadge state="archived" />}
          {required &&
            !wordingText(custom ? values[row.id] : row.shared).trim() && (
              <Badge variant="destructive">Required for PDF</Badge>
            )}
          {(custom || required) && (
            <WordingSourceBadge
              source={custom ? "custom" : "inherited"}
              className="h-auto min-h-5 max-w-full whitespace-normal"
            />
          )}
          {!row.included && (
            <span className="text-xs text-muted-foreground">Excluded</span>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="ms-auto"
            data-wording-customize={(!custom && !required) || undefined}
            aria-describedby={error && !custom ? errorId : undefined}
            onClick={() => {
              if (custom) {
                const next = { ...values };
                delete next[row.id];
                onChange(next);
              } else
                onChange({ ...values, [row.id]: structuredClone(row.shared) });
            }}
          >
            {custom ? (
              <RotateCcw aria-hidden="true" data-icon="inline-start" />
            ) : (
              <Pencil aria-hidden="true" data-icon="inline-start" />
            )}
            {custom
              ? caption
                ? "Use default label"
                : "Use career wording"
              : "Customize"}
          </Button>
        </div>
      )}
      {currentRole ? (
        <CareerTextField
          label={row.label}
          value={wordingText(values[row.id] ?? "")}
          error={error}
          description="Leave blank to omit the label. Choose which roles show it in Content & order."
          onChange={(value) => {
            const next = { ...values };
            if (value) next[row.id] = value;
            else delete next[row.id];
            onChange(next);
          }}
        />
      ) : custom ? (
        <>
          {row.rich ? (
            <CareerRichField
              hideLabel
              error={error}
              language={language}
              label={row.label}
              value={values[row.id]}
              onChange={(value) => onChange({ ...values, [row.id]: value })}
            />
          ) : (
            <CareerTextField
              hideLabel
              error={error}
              label={row.label}
              value={wordingText(values[row.id])}
              onChange={(value) => onChange({ ...values, [row.id]: value })}
            />
          )}
          <p className="text-xs wrap-anywhere whitespace-pre-wrap text-muted-foreground">
            {caption ? "Default label" : "Career wording"} · {shared || "Empty"}
          </p>
        </>
      ) : required || caption ? (
        <CareerTextField
          hideLabel
          label={row.label}
          value={shared}
          onChange={(value) => onChange({ ...values, [row.id]: value })}
        />
      ) : (
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">
          {shared || (
            <span className="text-muted-foreground">
              Empty · no career wording in this language
            </span>
          )}
        </p>
      )}
      {!currentRole && !custom && error && (
        <FieldError id={errorId}>{error}</FieldError>
      )}
    </AnimatedListItem>
  );
}

/** Edit one resume's wording overrides, grouped by their Career details owner.
 * @param props Committed records, the resume, override draft values, guarded navigation, and an optional transient focus request.
 * @returns One card per Profile, Summary, and section; entries are disclosures of compact wording rows.
 * @example <ResumeWordingEditor document={document} resume={resume} values={draft} onChange={change} navigate={navigate} />
 */
export function ResumeWordingEditor({
  document,
  resume,
  values,
  onChange,
  navigate,
  focusRequest = null,
  preview,
}: {
  document: CareerDocument;
  resume: CareerResume;
  values: CareerResume["overrides"];
  onChange: (value: CareerResume["overrides"]) => void;
  navigate: (destination: string) => void;
  focusRequest?: { fieldId: string } | null;
  preview?: LivePreview;
}) {
  const issues = useSyncExternalStore(
    preview?.subscribeIssues ?? noopSubscribe,
    preview?.getIssues ?? emptyIssues,
    emptyIssues,
  );
  const issueFor = (id: string) =>
    issues.find((issue) => issue.recordId === id)?.message;
  const groups = useMemo(
    () => resumeWordingGroups(document, resume),
    [document, resume],
  );
  const [showExcluded, setShowExcluded] = useState(false);
  const [openEntries, setOpenEntries] = useState<Record<string, boolean>>({});
  const [revealed, setRevealed] = useState<typeof focusRequest>(null);
  // Reveal a transient issue target before the workspace focuses its row.
  if (focusRequest !== revealed) {
    setRevealed(focusRequest);
    const id = focusRequest?.fieldId;
    for (const group of id ? groups : []) {
      const entry = group.entries.find((item) =>
        item.rows.some((row) => row.id === id),
      );
      const target = (entry?.rows ?? group.rows).find((row) => row.id === id);
      if (!target) continue;
      if (entry)
        setOpenEntries((current) => ({ ...current, [entry.id]: true }));
      if (!group.included || !target.included || (entry && !entry.included))
        setShowExcluded(true);
      break;
    }
  }
  const custom = (rows: ResumeWordingRow[]) =>
    rows.filter((row) => Object.hasOwn(values, row.id)).length;
  const visible = <T extends { included: boolean }>(items: T[]) =>
    showExcluded ? items : items.filter((item) => item.included);
  const groupRows = (group: (typeof groups)[number]) => [
    ...group.rows,
    ...group.entries.flatMap((entry) => entry.rows),
  ];
  const customCount = custom(groups.flatMap(groupRows));
  return (
    <div className="flex flex-col gap-4" lang={resume.language}>
      <p className="text-sm">
        Editing this resume only · {resume.name || "Untitled resume"} (
        {resume.language}). Custom wording replaces career wording in this
        resume only.
      </p>
      <p className="text-sm text-muted-foreground">
        Activate a language in Settings to create a resume in it. Existing
        resumes stay editable after deactivation. Issues shows what this resume
        needs for a PDF.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Field orientation="horizontal" className="w-auto">
          <FieldLabel>
            <Checkbox
              checked={showExcluded}
              onCheckedChange={(checked) => setShowExcluded(checked)}
            />
            Include excluded content
          </FieldLabel>
        </Field>
        <span className="text-xs text-muted-foreground">
          {customCount} custom in this resume
        </span>
      </div>
      {visible(groups).map((group) => {
        const groupCustom = custom(groupRows(group));
        return (
          <Card key={group.id} size="sm">
            <CardHeader variant="bar">
              <CardTitle
                size="section"
                className="flex flex-wrap items-center gap-2 [&>svg]:size-5 [&>svg]:shrink-0"
              >
                <ResumeFieldIcon owner={group.owner} icon={group.icon} />
                <span className="min-w-0 wrap-anywhere">{group.label}</span>
                {group.archived && <ContentStatusBadge state="archived" />}
              </CardTitle>
              {group.id !== "experience-dates" && (
                <CardDescription>
                  {group.id === "credential-captions"
                    ? "Customize the captions that appear beside credential dates. A date can print without a caption."
                    : group.id === "headings"
                      ? `Every heading this PDF shows needs wording in ${resume.language}. Customize it here or add it in Career details.`
                      : `${!group.included ? "Excluded · " : ""}${
                          groupCustom
                            ? `${groupCustom} custom for this resume`
                            : "Uses career wording"
                        }`}
                </CardDescription>
              )}
              {group.destination && (
                <CardAction>
                  <Button
                    variant="link"
                    size="xs"
                    aria-label={`Edit ${group.label} in Career details`}
                    onClick={() => navigate(group.destination)}
                  >
                    Edit in Career details
                    <ArrowRight aria-hidden="true" data-icon="inline-end" />
                  </Button>
                </CardAction>
              )}
            </CardHeader>
            <CardContent>
              <WordingList
                contextKey={`wording:${resume.id}:${group.id}:${showExcluded}`}
              >
                {visible(group.rows).map((row) => (
                  <WordingRow
                    key={row.id}
                    row={row}
                    resumeId={resume.id}
                    language={resume.language}
                    values={values}
                    onChange={onChange}
                    error={issueFor(row.id)}
                    surface="standard"
                    required={group.id === "headings"}
                  />
                ))}
                {visible(group.entries).map((entry) => {
                  const entryCustom = custom(entry.rows);
                  const rows = visible(entry.rows);
                  return (
                    <AnimatedListItem
                      key={entry.id}
                      itemId={entry.id}
                      data-list-id={entry.id}
                      surface="standard"
                      className="rounded-xl border p-3 text-card-foreground shadow-sm"
                      onPointerEnter={finishEntrance}
                      onFocusCapture={finishEntrance}
                    >
                      <Collapsible
                        open={!!openEntries[entry.id]}
                        onOpenChange={(open) =>
                          setOpenEntries((current) => ({
                            ...current,
                            [entry.id]: open,
                          }))
                        }
                      >
                        <div className="flex min-w-0 items-center gap-1">
                          <CollapsibleTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="sm"
                                className={cn(
                                  disclosureTriggerClassName,
                                  "min-w-0 flex-1",
                                )}
                              />
                            }
                          >
                            <DisclosureChevron />
                            <DisclosureLabel className="flex min-w-0 flex-wrap items-center gap-x-2">
                              <span className="wrap-anywhere">
                                {entry.label}
                              </span>
                              {entry.archived && (
                                <ContentStatusBadge state="archived" />
                              )}
                              {(!entry.included || entryCustom > 0) && (
                                <span className="text-xs font-normal text-muted-foreground">
                                  {[
                                    !entry.included && "Excluded",
                                    entryCustom > 0 && `${entryCustom} custom`,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              )}
                            </DisclosureLabel>
                          </CollapsibleTrigger>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Edit ${entry.label} in Career details`}
                            title="Edit in Career details"
                            onClick={() => navigate(entry.destination)}
                          >
                            <ArrowRight aria-hidden="true" />
                          </Button>
                        </div>
                        <CollapsibleContent>
                          <DisclosureGuide>
                            {rows.length ? (
                              <WordingList
                                contextKey={`wording:${resume.id}:${entry.id}`}
                              >
                                {rows.map((row) => (
                                  <WordingRow
                                    key={row.id}
                                    row={row}
                                    resumeId={resume.id}
                                    language={resume.language}
                                    values={values}
                                    onChange={onChange}
                                    error={issueFor(row.id)}
                                    surface="nested"
                                  />
                                ))}
                              </WordingList>
                            ) : (
                              <p className="text-sm text-muted-foreground">
                                No selected wording in this entry.
                              </p>
                            )}
                          </DisclosureGuide>
                        </CollapsibleContent>
                      </Collapsible>
                    </AnimatedListItem>
                  );
                })}
              </WordingList>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
