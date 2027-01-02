"use client";

import {
  ArrowLeft,
  Columns2,
  Download,
  FileText,
  Palette,
  Plus,
  Undo2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { z } from "zod";

import { AccountMenu } from "@/components/account/account-menu";
import {
  AccountPanel,
  GuestImport,
  openAuthPage,
  readGuestPackage,
  SignOutConfirmation,
} from "@/components/account/account-panel";
import { AiPanel } from "@/components/account/ai-panel";
import { ReleasesPanel } from "@/components/account/releases-panel";
import { BrandLoading } from "@/components/brand/brand-loading";
import { suggestionCount } from "@/components/career/agent-reviews";
import { AiMenu } from "@/components/career/ai-menu";
import {
  AiReviewDialog,
  type AiReviewFlow,
  type AiReviewLeave,
  type AiReviewStep,
  type ProposalStatus,
} from "@/components/career/ai-review-dialog";
import { BlockedWorkspace } from "@/components/career/blocked-workspace";
import { CareerSendPanel } from "@/components/career/career-agents";
import {
  CareerAiDialog,
  type CareerAiFlow,
} from "@/components/career/career-ai-dialog";
import {
  careerEntryLabel,
  CareerEntryList,
  CareerOrderEditor,
} from "@/components/career/career-entry-list";
import {
  CareerEntryEditor as EntryEditor,
  CareerFieldsEditor as FieldsEditor,
  CareerLinksEditor as LinksEditor,
  CareerRichField,
  CareerTextField as TextField,
} from "@/components/career/career-fields";
import { CareerOverview } from "@/components/career/career-overview";
import { CareerUpdateEditor } from "@/components/career/career-update-editor";
import { CareerWorkspaceShell } from "@/components/career/career-workspace-shell";
import { ConflictPanel } from "@/components/career/conflict-panel";
import { ContentLanguagePicker } from "@/components/career/content-language-picker";
import { DeleteCareerRecord } from "@/components/career/delete-career-record";
import { DeleteResume } from "@/components/career/delete-resume";
import { DeleteWorkspaceData } from "@/components/career/delete-workspace-data";
import { DraftRecoveryDialog } from "@/components/career/draft-recovery-dialog";
import { FormActions } from "@/components/career/form-actions";
import { LayoutFields } from "@/components/career/layout-editor";
import { libraryDestinationKind } from "@/components/career/library-navigation";
import { LiveOutput } from "@/components/career/live-output";
import {
  type CareerActions,
  careerDetailsQuickActions,
  entryQuickActions,
  resumeCollectionActions,
  sectionQuickActions,
} from "@/components/career/quick-actions";
import { RecoveryList } from "@/components/career/recovery-list";
import { ResumeComparison } from "@/components/career/resume-comparison";
import {
  ResumeVersions,
  VersionSummary,
} from "@/components/career/resume-versions";
import {
  CareerResumeCollection,
  ResumeActionsMenu,
  ResumeContentEditor,
  type ResumeIdentity,
  ResumeIdentityFields,
  ResumeManager,
  ResumeOverview,
  ResumeViewTabs,
  ResumeWordingEditor,
} from "@/components/career/resume-workspace";
import { SettingsDialog } from "@/components/career/settings-dialog";
import { SettingsSection } from "@/components/career/settings-section";
import {
  LayoutPresetsDialog,
  LibraryOverview,
  SetupEditor,
  SetupLibrary,
} from "@/components/career/setup-library";
import { VersionComparison } from "@/components/career/version-comparison";
import { WorkspaceBackups } from "@/components/career/workspace-backups";
import {
  type WorkspaceReplacement,
  WorkspaceReplacementDialog,
} from "@/components/career/workspace-replacement-dialog";
import { CareerSectionIcon } from "@/components/content/career-section-icon";
import { CareerSectionIconPicker } from "@/components/content/career-section-icon-picker";
import { FileCard } from "@/components/shared/file-card";
import { ContentStatusBadge } from "@/components/shared/semantic-badges/content-status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge, BadgeDot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardBody,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { FileDropzone } from "@/components/ui/file-dropzone";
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
import { toast } from "@/components/ui/toast";
import { useAccountActions } from "@/hooks/account/use-account-actions";
import { useAgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import { useLivePreview } from "@/hooks/output/use-live-preview";
import type { PdfViewPosition } from "@/hooks/output/use-pdf-document";
import { useResumeReview } from "@/hooks/output/use-resume-review";
import { useReleases } from "@/hooks/releases/use-releases";
import { useCareerProposals } from "@/hooks/review/use-career-proposal";
import type { ProposalSelection } from "@/hooks/review/use-proposal-import";
import { useReceivedCareer } from "@/hooks/review/use-received-career";
import { reviewCareerImpact } from "@/lib/career/career-impact";
import {
  defaultShareSelection,
  isCareerEmpty,
  sectionShareSelection,
} from "@/lib/career/career-share";
import { archiveBarrier, sameScope } from "@/lib/career/commit";
import { draftConflict } from "@/lib/career/conflict";
import { buildContentPatch } from "@/lib/career/content-proposal";
import { parseOriginalReview } from "@/lib/career/content-review";
import {
  layoutAppearance,
  layoutDefaults,
  layoutFromPreset,
  sameAppearance,
  sameLayout,
} from "@/lib/career/layout";
import { buildLayoutPatch, layoutKey } from "@/lib/career/layout-proposal";
import {
  careerDocumentSchema,
  createEntry,
  duplicateEntry,
  entrySchema,
  languageEvidenceSchema,
  readScope,
  resumeContentSchema,
  resumeDetailsDraftSchema,
  resumeLayoutSchema,
  sectionPropertiesSchema,
} from "@/lib/career/model";
import {
  destinationExists,
  destinationFromUrl,
  destinationScope,
  destinationUrl,
  isResumeComparison,
  parseDestination,
  settingsPanel,
  versionComparison,
} from "@/lib/career/navigation";
import {
  HAN_FORM_LABELS,
  hanForm,
  pageDirection,
} from "@/lib/career/output-text";
import { importPortable } from "@/lib/career/portable-import";
import {
  type CareerRecordTarget,
  type DeleteImpact,
  type RecordDeleteAttempt,
  reviewRecordDeletion,
} from "@/lib/career/record-deletion";
import { matchesDraftVersion, recoveryForScope } from "@/lib/career/recovery";
import {
  oversizedRecovery,
  recoveryFileKind,
  recoveryFiles,
} from "@/lib/career/recovery-export";
import { removedResumes } from "@/lib/career/resume-deletion";
import { removedRecords } from "@/lib/career/resume-review";
import {
  profileContactLabels,
  removeEntryChoices,
  type ResumeContent,
} from "@/lib/career/resumes";
import {
  buildProposalPatch,
  parseReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { CAREER_TERMS } from "@/lib/career/terminology";
import { BACKUP_FILENAME } from "@/lib/career/version-backup";
import { errorMessage } from "@/lib/error-message";
import { focusAndReveal, scrollMotion, scrollToElement } from "@/lib/scroll";
import type {
  AccountSession,
  AccountSessionStore,
} from "@/stores/account/session";
import { readySuggestions } from "@/stores/agent-reviews/agent-review-store";
import { openAccountBackend } from "@/stores/career/account-backend";
import {
  CareerController,
  type CareerDraftTarget,
  type CareerState,
} from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import type { LivePreview } from "@/stores/output/live-preview";
import type {
  AgentReviewSummary,
  AgentSuggestions,
} from "@/types-and-constants/agent-review";
import type {
  CareerDocument,
  CareerDraft,
  CareerEntry,
  CareerResume,
  CareerSection,
  ResumeOutputTarget,
} from "@/types-and-constants/career";
import {
  CAREER_TEMPLATE,
  JSON_FILES,
  mib,
  RECOVERY_BYTES,
  SECTION_KINDS,
  WORKSPACE_BYTES,
} from "@/types-and-constants/career";
import type { SaveFailureReason } from "@/types-and-constants/career-status";
import { appLayoutDefaults } from "@/types-and-constants/layout";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";
import {
  type IncomingVersion,
  VERSION_BACKUP_BYTES,
} from "@/types-and-constants/versions";

function download(value: unknown, filename: string) {
  const url = URL.createObjectURL(
    value instanceof Blob
      ? value
      : new Blob(
          [typeof value === "string" ? value : JSON.stringify(value, null, 2)],
          {
            type: "application/json;charset=utf-8",
          },
        ),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  try {
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function isEntryDestination(destination: string) {
  return /^(?:new-)?entry\//.test(destination);
}

/** Scroll the open entry form to the top of the workspace and focus its title. */
function revealEntryForm() {
  const scroller = document.querySelector<HTMLElement>(
    "[data-workspace-scroll]",
  );
  const heading = scroller?.querySelector<HTMLElement>(
    "[data-editing-form-heading]",
  );
  const form = heading?.closest("section");
  if (!scroller || !heading || !form) return false;
  heading.focus({ preventScroll: true });
  scrollToElement(scroller, form);
  return true;
}

/** Return focus to the form title after Save or Cancel disables the pressed button.
 * Focus the reader has already moved elsewhere is kept, and the page never scrolls.
 * @example focusFormHeading()
 */
function focusFormHeading() {
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body && !active.matches(":disabled"))
      return;
    document
      .querySelector<HTMLElement>("[data-editing-form-heading]")
      ?.focus({ preventScroll: true });
  });
}

type WorkspaceRevision = Pick<
  CareerHead,
  "workspaceId" | "generation" | "revision"
>;

function sameWorkspaceRevision(
  current: WorkspaceRevision | null,
  reviewed: WorkspaceRevision,
) {
  return (
    current?.workspaceId === reviewed.workspaceId &&
    current.generation === reviewed.generation &&
    current.revision === reviewed.revision
  );
}

function exportableDrafts(controller: CareerController) {
  const { draft, orderDraft, recovery } = controller.getSnapshot();
  return [
    ...recovery.filter(
      (item) =>
        item.draftId !== draft?.draftId && item.draftId !== orderDraft?.draftId,
    ),
    ...(draft && controller.isDirty("form") ? [draft] : []),
    ...(orderDraft && controller.isDirty("order") ? [orderDraft] : []),
  ];
}

function DraftEditor({
  scope,
  values,
  language,
  document,
  onChange,
  disabled = false,
  preview,
  focusRequest,
  onCreateEvidence,
  onOpenEntry,
}: {
  disabled?: boolean;
  preview?: LivePreview;
  focusRequest?: { fieldId: string } | null;
  scope: string;
  values: unknown;
  language: string;
  document: CareerDocument;
  onChange: (values: unknown) => void;
  /** Starts the guarded create-and-attach flow for a language entry. */
  onCreateEvidence?: (languageEntryId: string) => void;
  /** Opens another Career entry through guarded navigation. */
  onOpenEntry?: (entryId: string) => void;
}) {
  const [raw, setRaw] = useState<string | null>(null);
  const resume = document.resumes.find(
    (item) => item.id === scope.split("/")[1],
  );
  if (
    resume &&
    scope.startsWith("resume-details/") &&
    values &&
    typeof values === "object" &&
    "name" in values &&
    typeof values.name === "string"
  )
    return (
      <ResumeIdentityFields
        values={values as ResumeIdentity}
        onChange={onChange}
        document={document}
        resume={resume}
      />
    );
  if (
    resume &&
    scope.startsWith("resume-content/") &&
    careerDocumentSchema.shape.resumes.element
      .pick({ selection: true, profileSelection: true, summaryIncluded: true })
      .safeParse(values).success
  )
    return (
      <ResumeContentEditor
        preview={preview}
        focusRequest={focusRequest}
        document={document}
        resume={resume}
        values={values as ResumeContent}
        onChange={onChange}
      />
    );
  if (
    (scope === "sections" || scope.startsWith("entries/")) &&
    Array.isArray(values) &&
    values.every((value) => typeof value === "string")
  ) {
    const ids = values as string[];
    const records =
      scope === "sections"
        ? document.sections
        : (document.sections.find(
            (section) => section.id === scope.split("/")[1],
          )?.entries ?? []);
    return (
      <CareerOrderEditor
        ids={ids}
        records={records}
        scope={scope}
        onChange={onChange}
      />
    );
  }

  const sanitized = (() => {
    try {
      return JSON.parse(JSON.stringify(values), (key, value) =>
        ["fact", "url"].includes(key) && typeof value === "string" ? "" : value,
      );
    } catch {
      return null;
    }
  })();
  const safe =
    scope.startsWith("entry/") || scope.startsWith("new-entry/")
      ? entrySchema.safeParse(sanitized).success
      : scope.startsWith("language-evidence/")
        ? languageEvidenceSchema.safeParse(sanitized).success
        : scope === "profile"
          ? careerDocumentSchema.shape.profile.safeParse(sanitized).success
          : scope === "summary"
            ? careerDocumentSchema.shape.summary.safeParse(sanitized).success
            : scope.startsWith("section/") || scope.startsWith("new-section/")
              ? sectionPropertiesSchema.safeParse(sanitized).success
              : scope === "languages"
                ? careerDocumentSchema.shape.languages.safeParse(sanitized)
                    .success
                : scope.startsWith("entries/")
                  ? Array.isArray(sanitized) &&
                    sanitized.every(
                      (entry) => entrySchema.safeParse(entry).success,
                    )
                  : scope === "sections"
                    ? Array.isArray(sanitized) &&
                      sanitized.every(
                        (section) =>
                          sectionPropertiesSchema.safeParse(section).success,
                      )
                    : scope.startsWith("selection/") &&
                      careerDocumentSchema.shape.resumes.element.shape.selection.safeParse(
                        sanitized,
                      ).success;
  if (!safe)
    return (
      <TextField
        label="Recovered values (JSON)"
        multiline
        value={raw ?? JSON.stringify(values, null, 2)}
        onChange={(value) => {
          setRaw(value);
          try {
            onChange(JSON.parse(value));
          } catch {}
        }}
      />
    );
  if (scope.startsWith("selection/")) {
    const selection = values as CareerDocument["resumes"][number]["selection"];
    return (
      <FieldGroup>
        <p>Existing resume selections. Removal remains a draft until Save.</p>
        {selection.flatMap((selected) => {
          const section = document.sections.find(
            (item) => item.id === selected.sectionId,
          );
          return selected.entryIds.map((id) => {
            const entry = section?.entries.find((item) => item.id === id);
            return (
              <div className="flex flex-wrap items-center gap-2" key={id}>
                <span>{entry?.name || "Untitled entry"}</span>
                {(entry?.archived || section?.archived) && (
                  <ContentStatusBadge state="archived" />
                )}
                <Button
                  variant="outline"
                  onClick={() =>
                    onChange(
                      selection.map((item) =>
                        item.sectionId === selected.sectionId
                          ? removeEntryChoices(item, id, entry)
                          : item,
                      ),
                    )
                  }
                >
                  Remove from this resume
                </Button>
              </div>
            );
          });
        })}
      </FieldGroup>
    );
  }
  if (scope === "sections") {
    const sections = values as Omit<CareerSection, "entries">[];
    return (
      <FieldGroup>
        {sections.map((section, index) => (
          <div className="flex flex-wrap items-center gap-2" key={section.id}>
            <span>{section.name || section.kind}</span>
            <Button
              variant="outline"
              disabled={!index}
              onClick={() => {
                const next = [...sections];
                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                onChange(next);
              }}
            >
              Move section up
            </Button>
            <Button
              variant="outline"
              disabled={index === sections.length - 1}
              onClick={() => {
                const next = [...sections];
                [next[index + 1], next[index]] = [next[index], next[index + 1]];
                onChange(next);
              }}
            >
              Move section down
            </Button>
          </div>
        ))}
      </FieldGroup>
    );
  }
  if (
    scope.startsWith("language-evidence/") &&
    values &&
    typeof values === "object" &&
    "entry" in values &&
    values.entry &&
    typeof values.entry === "object" &&
    "fields" in values.entry &&
    Array.isArray(values.entry.fields)
  ) {
    const evidence = values as z.infer<typeof languageEvidenceSchema>;
    const owner = document.sections
      .flatMap((section) => section.entries)
      .find((entry) => entry.id === evidence.languageEntryId);
    const destinations = document.sections.filter(
      (section) => section.kind === "certifications" && !section.archived,
    );
    return (
      <FieldGroup>
        <p className="text-sm text-muted-foreground">
          Saved once under Certifications and attached to{" "}
          {owner ? careerEntryLabel(owner, language) : "this language"}. Save
          creates both together and returns to the language; Cancel returns
          without creating anything.
        </p>
        {destinations.length > 1 && (
          <Field>
            <FieldLabel htmlFor="evidence-section">
              Certifications section
            </FieldLabel>
            <Select
              value={evidence.sectionId}
              items={destinations.map((section) => ({
                value: section.id,
                label: section.name || "Certifications",
              }))}
              onValueChange={(sectionId) => {
                if (sectionId) onChange({ ...evidence, sectionId });
              }}
            >
              <SelectTrigger id="evidence-section">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {destinations.map((section) => (
                    <SelectItem key={section.id} value={section.id}>
                      {section.name || "Certifications"}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        )}
        <EntryEditor
          disabled={disabled}
          entry={evidence.entry}
          kind="certifications"
          language={language}
          onChange={(entry) => onChange({ ...evidence, entry })}
        />
      </FieldGroup>
    );
  }
  if (
    (scope.startsWith("entry/") || scope.startsWith("new-entry/")) &&
    values &&
    typeof values === "object" &&
    "fields" in values &&
    Array.isArray(values.fields)
  )
    return (
      <EntryEditor
        disabled={disabled}
        document={document}
        onOpenEntry={onOpenEntry}
        onCreateEvidence={
          onCreateEvidence &&
          (() => onCreateEvidence((values as CareerEntry).id))
        }
        entry={values as CareerEntry}
        kind={
          document.sections.find(
            (section) =>
              section.id === scope.split("/")[1] ||
              section.entries.some((entry) => entry.id === scope.split("/")[1]),
          )?.kind
        }
        language={language}
        onChange={onChange}
      />
    );
  if (scope === "profile") {
    const profile = values as CareerDocument["profile"];
    return (
      <FieldGroup>
        <FieldsEditor
          fields={profile.fields}
          profile
          language={language}
          onChange={(fields) => onChange({ ...profile, fields })}
        />
        <Separator />
        <LinksEditor
          links={profile.links}
          language={language}
          onChange={(links) => onChange({ ...profile, links })}
        />
      </FieldGroup>
    );
  }
  if (scope === "summary") {
    const summary = values as CareerDocument["summary"];
    return (
      <FieldGroup>
        <TextField
          label="Heading"
          description="The summary's heading in this language. Resumes that show the summary need it."
          value={summary.heading?.[language] ?? ""}
          onChange={(value) =>
            onChange({
              ...summary,
              heading: { ...summary.heading, [language]: value },
            })
          }
        />
        <CareerRichField
          disabled={disabled}
          label="Summary"
          language={language}
          value={summary.wording[language] ?? ""}
          onChange={(value) =>
            onChange({
              ...summary,
              wording: { ...summary.wording, [language]: value },
            })
          }
        />
      </FieldGroup>
    );
  }
  if (scope.startsWith("section/") || scope.startsWith("new-section/")) {
    const section = values as Omit<CareerSection, "entries">;
    return (
      <FieldGroup>
        {section.kind === "custom" && (
          <CareerSectionIconPicker
            value={section.icon}
            onChange={(icon) => onChange({ ...section, icon })}
            disabled={disabled}
          />
        )}
        <TextField
          label="Section internal name"
          value={section.name}
          onChange={(name) => onChange({ ...section, name })}
        />
        <TextField
          label="Section heading"
          value={section.heading[language] ?? ""}
          onChange={(value) =>
            onChange({
              ...section,
              heading: { ...section.heading, [language]: value },
            })
          }
        />
      </FieldGroup>
    );
  }
  if (scope === "languages")
    return (
      <LanguagesEditor
        values={values as CareerDocument["languages"]}
        onChange={onChange}
      />
    );
  if (scope.startsWith("entries/")) {
    const entries = values as CareerEntry[];
    return (
      <FieldGroup>
        <p>
          Order stays uncommitted until Save. Cancel restores the entire order.
        </p>
        {entries.map((entry, index) => (
          <div className="flex flex-wrap items-center gap-2" key={entry.id}>
            <span>{entry.name || "Untitled entry"}</span>
            {entry.archived && <ContentStatusBadge state="archived" />}
            <Button
              variant="outline"
              disabled={!index}
              onClick={() => {
                const next = [...entries];
                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                onChange(next);
              }}
            >
              Move up
            </Button>
            <Button
              variant="outline"
              disabled={index === entries.length - 1}
              onClick={() => {
                const next = [...entries];
                [next[index + 1], next[index]] = [next[index], next[index + 1]];
                onChange(next);
              }}
            >
              Move down
            </Button>
          </div>
        ))}
      </FieldGroup>
    );
  }
  return (
    <TextField
      label="Recovered values (JSON)"
      multiline
      value={raw ?? JSON.stringify(values, null, 2)}
      onChange={(value) => {
        setRaw(value);
        try {
          onChange(JSON.parse(value));
        } catch {}
      }}
    />
  );
}

function LanguagesEditor({
  values,
  onChange,
}: {
  values: CareerDocument["languages"];
  onChange: (value: CareerDocument["languages"]) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <ul className="flex flex-col divide-y rounded-xl border bg-card">
        {values.map((item) => {
          return (
            <li
              key={item.tag}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {item.tag}
                  <Badge variant={item.active ? "secondary" : "outline"}>
                    <BadgeDot active={item.active} />
                    {item.active ? "Active" : "Inactive"}
                  </Badge>
                </p>
                <p className="text-xs text-muted-foreground">
                  {pageDirection(item.tag) === "rtl"
                    ? "Right-to-left pages"
                    : "Left-to-right pages"}
                  {hanForm(item.tag) &&
                    ` · ${HAN_FORM_LABELS[hanForm(item.tag)!]} Han forms`}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`${item.active ? "Deactivate" : "Reactivate"} ${item.tag}`}
                onClick={() =>
                  onChange(
                    values.map((language) =>
                      language.tag === item.tag
                        ? { ...language, active: !language.active }
                        : language,
                    ),
                  )
                }
              >
                {item.active ? "Deactivate" : "Reactivate"}
              </Button>
            </li>
          );
        })}
      </ul>
      <ContentLanguagePicker
        existingTags={values.map(({ tag }) => tag)}
        onAdd={(tag) => onChange([...values, { tag, active: true }])}
      />
    </div>
  );
}

/** Create the controller for the mounted owner: account storage for a signed-in
 * (or expired, still-mounted) session, guest IndexedDB otherwise.
 * @param account Optional account session and store.
 * @returns {CareerController} Controller bound to exactly one owner.
 * @example createOwnerController({ store, session })
 */
function createOwnerController(account?: {
  store: AccountSessionStore;
  session: AccountSession;
}): CareerController {
  const session = account?.session;
  if (session?.kind !== "authenticated" && session?.kind !== "expired")
    return new CareerController();
  const identity = { userId: session.user.id, sessionId: session.sessionId };
  return new CareerController({
    owner: "account",
    openBackend: () =>
      openAccountBackend(identity, {
        onSessionInvalid: () => account?.store.invalidate(),
      }),
  });
}

type DataActionSection = "workspace" | "drafts" | "sample";

/** One draft file in the import list; `job` cancels only that file. */
type DraftImport = {
  id: string;
  file: File;
  job: AbortController;
  status: "waiting" | "reading" | "saving" | "done" | "manifest" | "stopped";
  error?: string;
  /** Nothing was written, so the same file can be read again. */
  retryable?: boolean;
};

const DRAFT_IMPORT_STATUS: Record<DraftImport["status"], string> = {
  waiting: "Waiting",
  reading: "Validating…",
  saving: "Adding to draft recovery…",
  done: "Added to draft recovery",
  manifest: "Inventory only · no drafts to import",
  stopped: "Not imported",
};

const PREVIOUS_WORKSPACE_EXPLANATION =
  "Verso kept a copy of the workspace you had before the replacement.";

const PREVIOUS_WORKSPACE_UNAVAILABLE =
  "The previous workspace you reviewed is no longer available.";

export function CareerWorkspace({
  controller: supplied,
  account,
}: {
  controller?: CareerController;
  /** Account session; the parent remounts this workspace when the owner changes. */
  account?: { store: AccountSessionStore; session: AccountSession };
}) {
  const [controller] = useState(
    () => supplied ?? createOwnerController(account),
  );
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const entryListRevision = useMemo(
    () => ({ head: state.head, orderDraft: state.orderDraft }),
    [state.head, state.orderDraft],
  );
  const [view, setView] = useState({
    index: 0,
    destination: "overview",
    background: "overview",
  });
  const [inlineOrderReview, setInlineOrderReview] = useState<string | null>(
    null,
  );
  const [resolvedRecoveryScopes, setResolvedRecoveryScopes] = useState<
    string[]
  >([]);
  const panel = settingsPanel(view.destination);
  const destination = panel ? view.background : view.destination;
  const canReplaceWorkspace = state.durable && state.storageMode !== "session";
  const settingsDraft =
    state.draft?.scope === "languages" || state.draft?.scope === "defaults";
  const settingsReturnFocus = useRef<HTMLElement | null>(null);
  const [issueFocus, setIssueFocus] = useState<{
    fieldId: string;
    resumeId: string;
    scope: string;
    focusRow?: boolean;
  } | null>(null);
  useEffect(() => {
    if (!issueFocus) return;
    const frame = requestAnimationFrame(() => {
      const { scope, resumeId, fieldId, focusRow } = issueFocus;
      const row =
        scope === "resume-wording"
          ? document.getElementById(`resume-wording-${resumeId}-${fieldId}`)
          : document.querySelector<HTMLElement>(
              scope === "career"
                ? "[data-editing-form-heading]"
                : `[data-preview-field="${CSS.escape(fieldId)}"]`,
            );
      const control =
        focusRow || row?.matches("input,button,[role=checkbox]")
          ? row
          : (row?.querySelector<HTMLElement>(
              'input, textarea, [contenteditable="true"]',
            ) ??
            row?.querySelector<HTMLElement>(
              'button[data-wording-customize], button, [role="checkbox"], [role="combobox"]',
            ));
      if (control) focusAndReveal(control);
    });
    return () => cancelAnimationFrame(frame);
  }, [issueFocus]);
  const [language, setLanguage] = useState("");
  const [kind, setKind] = useState<CareerSection["kind"]>("experience");
  const [guard, setGuard] = useState<{
    action: () => void;
    targets: CareerDraftTarget[];
    issueNavigation?: boolean;
    proposalNavigation?: string;
    onCancel?: () => void;
  } | null>(null);
  const [aiFlow, setAiFlow] = useState<AiReviewFlow | null>(null);
  const aiFlowId = useRef(0);
  // What closing the review would discard, reported by its dialog.
  const proposalStatus = useRef<ProposalStatus>({
    loaded: false,
    pending: 0,
    unread: false,
  });
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalNotice, setProposalNotice] = useState("");
  const latestAiFlow = useRef({ flow: aiFlow, busy: proposalBusy });
  useEffect(() => {
    latestAiFlow.current = { flow: aiFlow, busy: proposalBusy };
  }, [aiFlow, proposalBusy]);
  // A new object shows the preview pane so a staged Layout can be inspected.
  const [previewRequest, setPreviewRequest] = useState<object | null>(null);
  const proposalJob = useRef<AbortController | null>(null);
  const [review, setReview] = useState<WorkspaceReplacement | null>(null);
  const [replacementProgress, setReplacementProgress] = useState("");
  // The open "Workspace replaced" toast; its Undo applies only to this generation.
  const replacementToast = useRef<{
    id: string;
    workspaceId: string;
    generation: number;
  } | null>(null);
  // Counts confirmed replacements whose Settings should close onto the new Overview.
  const [replacementLanding, setReplacementLanding] = useState(0);
  const [reviewFailure, setReviewFailure] = useState<{
    message: string;
    reason?: SaveFailureReason;
  } | null>(null);
  const [previousCheck, setPreviousCheck] = useState<{
    key: string;
    previous?: WorkspaceRevision;
    error?: string;
  } | null>(null);
  const [previousRetry, setPreviousRetry] = useState(0);
  const previousKey =
    (panel === "data" || review?.kind === "restore") &&
    canReplaceWorkspace &&
    state.head
      ? JSON.stringify([
          view.index,
          state.head.workspaceId,
          state.head.generation,
          previousRetry,
        ])
      : null;
  const previousAvailability =
    previousKey === previousCheck?.key ? previousCheck : null;
  const retained = previousAvailability?.previous;
  const previousAvailable =
    retained !== undefined &&
    state.head?.workspaceId === retained.workspaceId &&
    state.head.generation === retained.generation + 1;
  useEffect(() => {
    if (previousKey === null) return;
    let active = true;
    void controller.previous().then(
      (head) => {
        if (active)
          setPreviousCheck({
            key: previousKey,
            previous: head && {
              workspaceId: head.workspaceId,
              generation: head.generation,
              revision: head.revision,
            },
          });
      },
      (error: unknown) => {
        if (active)
          setPreviousCheck({
            key: previousKey,
            error: errorMessage(error),
          });
      },
    );
    return () => {
      active = false;
    };
  }, [controller, previousKey]);
  const [localError, setLocalError] = useState("");
  const [sessionReview, setSessionReview] = useState<{
    head: CareerHead;
    previous?: CareerHead;
  } | null>(null);
  const [sessionExportChoice, setSessionExportChoice] = useState(false);
  const [sessionReviewError, setSessionReviewError] = useState("");
  // Both versions of a conflicted form scope, derived from committed state and the draft baseline.
  const formConflict = useMemo(
    () =>
      state.head && state.draft ? draftConflict(state.head, state.draft) : null,
    [state.head, state.draft],
  );
  const orderConflict = useMemo(
    () =>
      state.head && state.orderDraft
        ? draftConflict(state.head, state.orderDraft)
        : null,
    [state.head, state.orderDraft],
  );
  const [addingSection, setAddingSection] = useState(false);
  const [deleteReview, setDeleteReview] = useState<{
    target: CareerRecordTarget;
    impact?: DeleteImpact;
    attempt?: RecordDeleteAttempt;
    notice: string;
    busy?: boolean;
  } | null>(null);
  const deleteReviewVersion = useRef(0);
  const handledRecoveredDeletion = useRef<string | undefined>(undefined);
  const handledResumeDeletion = useRef<CareerState["deletedResume"]>(null);
  const [recordRecoveryClosed, setRecordRecoveryClosed] = useState(false);
  const [draftRecoveryOpen, setDraftRecoveryOpen] = useState(false);
  const [addingResume, setAddingResume] = useState(false);
  const [comparisonVisit, setComparisonVisit] = useState(0);
  const [libraryEditorRequest, setLibraryEditorRequest] = useState<
    object | null
  >(null);
  // Bound to one draft: Save, Cancel, or Discard resolves it, so later edits never revive it.
  const [presetNotice, setPresetNotice] = useState<{
    scope: string;
    name: string;
    draftId: string;
  } | null>(null);
  if (presetNotice && state.draft?.draftId !== presetNotice.draftId)
    setPresetNotice(null);
  const [rawExport, setRawExport] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [importPending, setImportPending] = useState<DataActionSection | null>(
    null,
  );
  const [dataError, setDataError] = useState<{
    section: DataActionSection;
    message: string;
  } | null>(null);
  const [workspaceImport, setWorkspaceImport] = useState<{
    file: File;
    error?: string;
  } | null>(null);
  const [draftImports, setDraftImports] = useState<DraftImport[]>([]);
  const importJob = useRef<AbortController | null>(null);
  const replacementJob = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      importJob.current?.abort();
      replacementJob.current?.abort();
      proposalJob.current?.abort();
    },
    [],
  );
  const route = useRef({
    index: 0,
    restoring: false,
    allowed: false,
    destination: "overview",
    background: "overview",
  });
  const workspaceViews = useRef(
    new Map<number, { scroll: number; focusId: string | undefined }>(),
  );
  const restoreWorkspace = useRef<{
    index: number;
    history: boolean;
    /** Entry form to bring into view once it is mounted. */
    entry?: boolean;
    /** Entry list shown when navigation began, and where the page was scrolled. */
    from?: { list: Element | null; scroll: number };
  } | null>(null);
  const rememberWorkspace = useCallback(() => {
    if (settingsPanel(route.current.destination)) return;
    const node = document.querySelector<HTMLElement>("[data-workspace-scroll]");
    const active = document.activeElement;
    workspaceViews.current.set(route.current.index, {
      scroll: node?.scrollTop ?? 0,
      focusId:
        active instanceof HTMLElement && node?.contains(active)
          ? active.id
          : undefined,
    });
  }, []);
  useEffect(() => {
    const pending = restoreWorkspace.current;
    if (!pending || panel || issueFocus) return;
    restoreWorkspace.current = null;
    const frame = requestAnimationFrame(() => {
      const remembered = pending.history
        ? workspaceViews.current.get(pending.index)
        : undefined;
      const node = document.querySelector<HTMLElement>(
        "[data-workspace-scroll]",
      );
      const { from } = pending;
      // The same list is still on screen, so the page moves instead of changing.
      const samePage = !remembered && from?.list?.isConnected === true;
      // Closing the previous form can shorten the page and shift its position.
      if (node)
        node.scrollTop = samePage ? from.scroll : (remembered?.scroll ?? 0);
      if (!remembered && pending.entry && revealEntryForm()) return;
      if (samePage) node?.scrollTo({ top: 0, behavior: scrollMotion() });
      const target =
        (remembered?.focusId
          ? document.getElementById(remembered.focusId)
          : null) ??
        document.querySelector<HTMLElement>("[data-workspace-heading]");
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [view, panel, issueFocus]);
  const routeTargets = useCallback(
    (next: string) => {
      const current = route.current;
      const draft = controller.getSnapshot().draft;
      if (
        settingsPanel(current.destination) &&
        !settingsPanel(next) &&
        next === current.background &&
        !["languages", "defaults"].includes(draft?.scope ?? "")
      )
        return [];
      return controller.navigationTargets(next);
    },
    [controller],
  );

  const resolveTargets = useCallback(
    (
      targets: CareerDraftTarget[],
      action: () => void,
      issueNavigation = false,
      onBlocked?: () => void,
      proposalEditor?: string,
    ) => {
      if (controller.getSnapshot().saving) {
        onBlocked?.();
        return;
      }
      const dirty = targets.filter((target) => controller.isDirty(target));
      const clean = targets.filter((target) => !controller.isDirty(target));
      const proceed = () => {
        if (dirty.length)
          setGuard({
            action,
            targets: dirty,
            issueNavigation,
            proposalNavigation: proposalEditor,
            onCancel: onBlocked,
          });
        else action();
      };
      if (clean.length)
        void (async () => {
          for (const target of clean) {
            const state = controller.getSnapshot();
            if (!(target === "form" ? state.draft : state.orderDraft)) continue;
            if ((await controller.cancel(target)).kind !== "discarded") {
              onBlocked?.();
              return;
            }
          }
          proceed();
        })().catch(() => onBlocked?.());
      else proceed();
    },
    [controller],
  );
  const resolveGuard = async (save: boolean) => {
    if (!guard || controller.getSnapshot().saving) return;
    const [target, ...remaining] = guard.targets;
    if (save) {
      if (!(await controller.save(false, target))) return;
      if (target === "form") setPresetNotice(null);
    } else {
      if ((await controller.cancel(target)).kind !== "discarded") return;
    }
    if (controller.isDirty(target)) return;
    if (remaining.length) setGuard({ ...guard, targets: remaining });
    else {
      setGuard(null);
      guard.action();
    }
  };

  useEffect(() => {
    void controller.initialize();
    const focus = () => {
      void controller.sync("focus");
    };
    const visibility = () => {
      if (document.visibilityState === "hidden")
        void controller.flushRecovery();
      else void controller.sync("visible");
    };
    const online = () => {
      void controller.sync("online");
    };
    // Input marks the owner active; idle tabs pause periodic account checks.
    const activity = () => controller.activity();
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (
        controller.hasUnsavedChanges() ||
        controller.getSnapshot().sessionCommits > 0 ||
        proposalStatus.current.pending > 0 ||
        proposalStatus.current.unread
      )
        event.preventDefault();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("beforeunload", beforeUnload);
    for (const type of ["pointerdown", "keydown"] as const)
      window.addEventListener(type, activity, { passive: true });
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", online);
      for (const type of ["pointerdown", "keydown"] as const)
        window.removeEventListener(type, activity);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("beforeunload", beforeUnload);
      controller.dispose();
    };
  }, [controller]);

  useEffect(() => {
    if (!state.ready) return;
    const openDestination = (incoming: string, history = false) => {
      const next = parseDestination(incoming);
      if (route.current.destination !== next) {
        setInlineOrderReview(null);
        setResolvedRecoveryScopes([]);
      }
      const nextPanel = settingsPanel(next);
      const background = nextPanel
        ? parseDestination(window.history.state?.versoBackground ?? "overview")
        : next;
      route.current.destination = next;
      route.current.background =
        settingsPanel(background) || background === "unavailable"
          ? "overview"
          : background;
      if (!nextPanel)
        restoreWorkspace.current = {
          index: route.current.index,
          history,
          entry: isEntryDestination(next),
        };
      setView({
        index: route.current.index,
        destination: next,
        background: route.current.background,
      });
      const editing = destinationScope(next);
      const { head, draft, recovery } = controller.getSnapshot();
      if (
        editing &&
        head &&
        (destinationExists(head.document, next, draft?.scope) ||
          (readScope(head.document, editing) === null &&
            recoveryForScope(recovery, editing)))
      )
        controller.open(
          editing,
          editing.startsWith("entries/") ? "order" : "form",
        );
    };
    const initial = destinationFromUrl(window.location);
    route.current.index = Number.isSafeInteger(window.history.state?.versoIndex)
      ? window.history.state.versoIndex
      : 0;
    const initialUrl = destinationUrl(
      new URL(window.location.href),
      parseDestination(initial),
    );
    window.history.replaceState(
      { ...window.history.state, versoIndex: route.current.index },
      "",
      initialUrl,
    );
    openDestination(initial);
    const pop = (event: PopStateEvent) => {
      if (route.current.restoring) {
        route.current.restoring = false;
        return;
      }
      rememberWorkspace();
      const next = destinationFromUrl(window.location);
      const index = Number.isSafeInteger(event.state?.versoIndex)
        ? event.state.versoIndex
        : 0;
      const delta = index - route.current.index;
      const targets = routeTargets(parseDestination(next));
      if (
        targets.some((target) => controller.isDirty(target)) &&
        !route.current.allowed &&
        delta
      ) {
        route.current.restoring = true;
        window.history.go(-delta);
        resolveTargets(targets, () => {
          route.current.allowed = true;
          window.history.go(delta);
        });
      } else {
        route.current.allowed = false;
        resolveTargets(targets, () => {
          route.current.index = index;
          openDestination(next, true);
        });
      }
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [
    controller,
    state.ready,
    resolveTargets,
    routeTargets,
    rememberWorkspace,
  ]);

  const documentValue = state.head?.document;
  const activeResume = documentValue?.resumes.find(
    (item) =>
      item.id === destination.split("/")[1] &&
      /^(resume|resume-overview|resume-versions|resume-details|resume-content|resume-wording|resume-layout|selection)\//.test(
        destination,
      ),
  );
  const keepPreviewCurrent = Boolean(
    activeResume &&
    /^(resume-layout|resume-wording|resume-content)\//.test(destination),
  );
  const releases = useReleases({
    session: account?.session,
    onSessionInvalid: () => account?.store.invalidate(),
    versionsDestination: destination.startsWith("resume-versions/")
      ? destination
      : undefined,
  });
  const releaseStore = releases?.store;
  const agents = useAgentReviews({
    session: account?.session,
    onSessionInvalid: () => account?.store.invalidate(),
    onArrival: (review) =>
      toast.add({
        type: "success",
        title: `${review.appName} sent suggestions`,
        description: `Open them for ${review.resumeName || "Untitled resume"} from the AI menu.`,
      }),
  });
  const agentStore = agents?.store;
  /** Received suggestions behind each staged, unsaved draft. */
  const stagedSuggestions = useRef(
    new Map<string, { id: string; number: number }[]>(),
  );
  useEffect(
    () =>
      controller.onSaved((draftId) => {
        const staged = stagedSuggestions.current.get(draftId);
        stagedSuggestions.current.delete(draftId);
        for (const { id, number } of staged ?? [])
          void agentStore?.markHandled(id, number).catch(() => {});
      }),
    [controller, agentStore],
  );
  const careerProposals = useCareerProposals(controller, state);
  const [careerAi, setCareerAi] = useState<CareerAiFlow | null>(null);
  const [careerAiNotice, setCareerAiNotice] = useState("");
  const [updateError, setUpdateError] = useState("");
  const accountMode = state.storageMode === "account";
  const receivedCareer = useReceivedCareer({
    agents: accountMode ? agents : null,
    proposals: careerProposals,
    head: state.head,
    reviewing: careerAi?.open === true && careerAi.step === "review",
    onArrival: ({ appName, changes }, id) => {
      const notice = toast.add({
        type: "success",
        title: `${appName} sent suggestions`,
        description: `${suggestionCount(changes)} for your Career details.`,
        timeout: 15_000,
        actionProps: {
          children: "Review",
          onClick: () => {
            toast.close(notice);
            openCareerAi("review", id);
          },
        },
      });
    },
    onError: (description) =>
      toast.add({
        type: "error",
        title: "Suggestions could not be updated",
        description,
      }),
  });
  // Replacement, restore and reset move version shares between workspace slots.
  const shareGeneration = accountMode ? state.head?.generation : undefined;
  const seenShareGeneration = useRef(shareGeneration);
  useEffect(() => {
    const seen = seenShareGeneration.current;
    seenShareGeneration.current = shareGeneration;
    if (seen !== undefined && shareGeneration !== seen)
      for (const store of [releaseStore, agentStore])
        void store?.load({ supersede: true }).catch(() => {});
  }, [releaseStore, agentStore, shareGeneration]);
  const preview = useLivePreview(
    controller,
    activeResume?.id ?? "",
    keepPreviewCurrent,
    state.preferences.livePreview,
  );
  const aiReview = useResumeReview(
    controller,
    preview.coordinator,
    accountMode,
    accountMode ? releaseStore : null,
    accountMode ? agentStore : null,
  );
  // Permanent deletion ends the review links and sent reviews that contain the deleted records.
  const listedDocument = useRef(documentValue);
  useEffect(() => {
    const before = listedDocument.current;
    listedDocument.current = documentValue;
    if (
      before &&
      documentValue &&
      before !== documentValue &&
      (removedRecords(before, documentValue).length ||
        removedResumes(before, documentValue).length)
    ) {
      if (releaseStore?.getSnapshot().list?.reviewLinks.length)
        void releaseStore.load({ supersede: true }).catch(() => {});
      if (agentStore?.getSnapshot().connections?.reviews.length)
        void agentStore.load({ supersede: true }).catch(() => {});
    }
  }, [releaseStore, agentStore, documentValue]);
  const previewResume =
    activeResume ??
    documentValue?.resumes.find((resume) => resume.id === preview.selected) ??
    documentValue?.resumes[0];
  const readingIdentity = JSON.stringify([
    state.head?.workspaceId,
    state.head?.generation,
    previewResume?.id,
  ]);
  const [reading, setReading] = useState(() => ({
    identity: readingIdentity,
    ref: { current: { page: 1, scale: "page-width" } as PdfViewPosition },
  }));
  if (reading.identity !== readingIdentity)
    setReading({
      identity: readingIdentity,
      ref: { current: { page: 1, scale: "page-width" } },
    });
  const contentLanguage =
    activeResume?.language ||
    language ||
    documentValue?.languages[0].tag ||
    "en-US";
  const navigate = (
    incoming: string,
    initialValues?: unknown,
    focusFieldId?: string,
    replace = false,
    issueNavigation = false,
  ) => {
    const next = parseDestination(incoming);
    const entry = isEntryDestination(next);
    const from = {
      list: document.querySelector("[data-career-entry-list]"),
      scroll: document.querySelector("[data-workspace-scroll]")?.scrollTop ?? 0,
    };
    const focusIssue = () =>
      setIssueFocus(
        focusFieldId
          ? {
              fieldId: focusFieldId,
              resumeId: next.split("/")[1],
              scope: next.split("/")[0],
            }
          : null,
      );
    const perform = () => {
      rememberWorkspace();
      focusIssue();
      setPresetNotice(null);
      const nextPanel = settingsPanel(next);
      const current = route.current;
      // The first reorder only names the order draft in the URL; the list stays put.
      const reordering =
        next.startsWith("entries/") &&
        current.destination === next.replace(/^entries/, "list");
      const background = nextPanel
        ? settingsPanel(current.destination)
          ? current.background
          : destination
        : next;
      if (nextPanel && !settingsPanel(current.destination))
        settingsReturnFocus.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
      if (current.destination !== next) {
        setInlineOrderReview(null);
        setResolvedRecoveryScopes([]);
        if (!replace) current.index++;
        const url = destinationUrl(new URL(window.location.href), next);
        window.history[replace ? "replaceState" : "pushState"](
          {
            ...window.history.state,
            versoIndex: current.index,
            versoBackground: nextPanel ? background : undefined,
            versoSettingsStart: nextPanel
              ? settingsPanel(current.destination)
                ? window.history.state?.versoSettingsStart
                : current.index - (replace ? 0 : 1)
              : undefined,
          },
          "",
          url,
        );
      } else if (isResumeComparison(next)) {
        setComparisonVisit((visit) => visit + 1);
      }
      current.destination = next;
      current.background = background;
      if (!nextPanel && !focusFieldId && !reordering)
        restoreWorkspace.current = {
          index: current.index,
          history:
            settingsPanel(view.destination) !== null &&
            background === view.background,
          entry,
          from,
        };
      setView({ index: current.index, destination: next, background });
      const editing = destinationScope(next);
      const { head, draft, recovery } = controller.getSnapshot();
      const recoverable = editing ? recoveryForScope(recovery, editing) : null;
      if (
        editing &&
        head &&
        (destinationExists(
          head.document,
          next,
          initialValues !== undefined ? editing : draft?.scope,
        ) ||
          (readScope(head.document, editing) === null && recoverable))
      )
        controller.open(
          editing,
          editing.startsWith("entries/") ? "order" : "form",
        );
      if (initialValues !== undefined && !recoverable)
        controller.change(
          initialValues,
          editing?.startsWith("entries/") ? "order" : "form",
        );
    };
    if (
      view.destination === next &&
      controller.getSnapshot().draft?.scope === next &&
      initialValues === undefined
    ) {
      focusIssue();
      if (entry && !focusFieldId) requestAnimationFrame(revealEntryForm);
      return;
    }
    resolveTargets(routeTargets(next), perform, issueNavigation);
  };
  useEffect(() => {
    const recovered = state.recoveredRecordDeletion;
    if (
      !recovered ||
      state.saving ||
      !documentValue ||
      recovered.request.operationId === handledRecoveredDeletion.current
    )
      return;
    handledRecoveredDeletion.current = recovered.request.operationId;
    const { kind, id } = recovered.request.target;
    const [openKind, openId] = route.current.destination.split("/");
    const wasOpen =
      openId === id &&
      (kind === "entry"
        ? openKind === "entry"
        : ["list", "section", "entries"].includes(openKind));
    if (!wasOpen || destinationExists(documentValue, route.current.destination))
      return;
    navigate(
      kind === "entry" && recovered.sectionId
        ? `list/${recovered.sectionId}`
        : "overview",
      undefined,
      undefined,
      true,
    );
    // navigate reads the live route and performs the existing draft guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.recoveredRecordDeletion, state.saving, documentValue]);
  useEffect(() => {
    const deleted = state.deletedResume;
    if (!deleted || deleted === handledResumeDeletion.current) return;
    handledResumeDeletion.current = deleted;
    const { mode, resumeId, nextId, impact } = deleted;
    const links =
      impact.latest.length + impact.pinned.length + impact.shares.length;
    if (links) void releaseStore?.load({ supersede: true }).catch(() => {});
    const removed = [
      impact.versions.length &&
        `${impact.versions.length} private ${impact.versions.length === 1 ? "version" : "versions"} deleted`,
      links && `${links} public ${links === 1 ? "URL" : "URLs"} revoked`,
    ].filter(Boolean);
    toast.add({
      type: "success",
      title: `${impact.name || "Untitled resume"} deleted`,
      description: removed.join(" · ") || undefined,
    });
    if (
      mode === "delete" ||
      route.current.destination.split("/")[1] === resumeId
    )
      navigate("resumes", undefined, undefined, mode !== "delete");
    if (mode !== "delete") return;
    // Let the dialog close and the collection render before choosing a target.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        (
          (nextId &&
            document.querySelector<HTMLElement>(
              `[aria-label="Resume collection"] [data-list-id="${CSS.escape(nextId)}"] [data-resume-actions]`,
            )) ||
          document.querySelector<HTMLElement>("[data-workspace-heading]")
        )?.focus(),
      ),
    );
    // navigate reads the live route; each deletion is handled once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.deletedResume]);
  /** Reopen the current destination's form after its draft was resolved in place. */
  const reopenForm = () => {
    const current = route.current.destination;
    const editing = destinationScope(current);
    const { head } = controller.getSnapshot();
    if (
      editing &&
      !editing.startsWith("entries/") &&
      head &&
      destinationExists(head.document, current)
    )
      controller.open(editing);
  };
  /** Undo or redo with the current form still open; edited drafts are resolved first. */
  const workspaceHistory = (direction: "undo" | "redo") => {
    const targets = controller.navigationTargets();
    if (targets.some((target) => controller.isDirty(target))) {
      resolveTargets(targets, reopenForm);
      return;
    }
    void (async () => {
      for (const target of targets)
        if (
          (await controller.cancel(target, target === "form")).kind !==
          "discarded"
        )
          return;
      await controller.history(direction);
    })();
  };
  const unconfirmedAccountWork =
    state.recovery.length +
    Number(Boolean(state.recordDeletion)) +
    [state.draft, state.orderDraft].filter((draft) => draft?.operationId)
      .length;
  const accountActions = useAccountActions({
    store: account?.store,
    unconfirmed: unconfirmedAccountWork,
    resolveDrafts: (action) =>
      resolveTargets(controller.navigationTargets(), action),
  });
  /** Return to the view behind Settings, then continue unless a draft keeps the user here. */
  const leaveSettings = (after?: () => void) => {
    const background = route.current.background;
    resolveTargets(routeTargets(background), () => {
      const start = window.history.state?.versoSettingsStart;
      if (
        Number.isSafeInteger(start) &&
        start >= 0 &&
        start < route.current.index
      ) {
        route.current.allowed = true;
        // Going back is asynchronous; the workspace's own listener runs first.
        if (after) window.addEventListener("popstate", after, { once: true });
        window.history.go(start - route.current.index);
      } else {
        navigate(background, undefined, undefined, true);
        after?.();
      }
    });
  };
  const closeSettings = () => leaveSettings();
  const openOutputIssue = (target: ResumeOutputTarget) => {
    if (target.destination === destination) {
      const [scope, resumeId] = target.destination.split("/");
      setIssueFocus({ fieldId: target.fieldId, resumeId, scope });
      return;
    }
    navigate(target.destination, undefined, target.fieldId, false, true);
  };
  const resetAt = state.workspaceReset?.at;
  const handledReset = useRef<number | undefined>(undefined);
  useEffect(() => {
    const reset = controller.getSnapshot().workspaceReset;
    // Navigation waits until the deletion settles (navigation is refused while saving).
    if (!resetAt || !reset || state.saving || handledReset.current === resetAt)
      return;
    handledReset.current = resetAt;
    // The deleted workspace's resumes and records no longer exist: show the fresh
    // Overview with no resume selected, and forget its public PDF state.
    void releases?.store.reset();
    void agents?.store.reset();
    navigate("overview", undefined, undefined, true);
    if (reset.source === "elsewhere")
      toast.add({
        type: "info",
        title: "Workspace data was deleted in another tab or device",
        description: "This tab now shows the fresh workspace.",
      });
    // Runs once per adopted fresh workspace; `navigate` reads current routing state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetAt, state.saving]);
  const handledLanding = useRef(0);
  useEffect(() => {
    // Waits for the replacement to settle (navigation is refused while saving).
    if (
      !replacementLanding ||
      state.saving ||
      handledLanding.current === replacementLanding
    )
      return;
    handledLanding.current = replacementLanding;
    // The replaced workspace's resumes and records may not exist in the adopted one.
    navigate("overview", undefined, undefined, true);
    // Runs once per confirmed replacement; `navigate` reads current routing state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replacementLanding, state.saving]);
  const replacedWorkspaceId = state.head?.workspaceId;
  const replacedGeneration = state.head?.generation;
  useEffect(() => {
    // Undo applies only to the generation it announced.
    const shown = replacementToast.current;
    if (
      shown &&
      (shown.workspaceId !== replacedWorkspaceId ||
        shown.generation !== replacedGeneration)
    ) {
      toast.close(shown.id);
      replacementToast.current = null;
    }
  }, [replacedWorkspaceId, replacedGeneration]);
  const exportWorkspace = (head = state.head!) => {
    const content = JSON.stringify({
      format: "verso.workspace",
      template: CAREER_TEMPLATE,
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      workspaceId: head.workspaceId,
      document: head.document,
    });
    if (new TextEncoder().encode(content).byteLength > WORKSPACE_BYTES)
      throw new Error(
        `Workspace backup exceeds the ${mib(WORKSPACE_BYTES)} file limit including its envelope. No content was truncated or changed.`,
      );
    download(content, "verso-workspace.json");
  };
  const [backupPending, setBackupPending] = useState(false);
  const exportBackup = async () => {
    setBackupPending(true);
    setDataError(null);
    try {
      download(await controller.exportBackup(), BACKUP_FILENAME);
    } catch (error) {
      setDataError({ section: "workspace", message: errorMessage(error) });
    } finally {
      setBackupPending(false);
    }
  };
  const canExportDrafts = exportableDrafts(controller).length > 0;
  const downloadRecovery = (allowRaw: boolean) => {
    const drafts = exportableDrafts(controller);
    if (!drafts.length) return;
    const reportError = (message: string) => {
      if (settingsPanel(route.current.destination) === "data")
        setDataError(message ? { section: "drafts", message } : null);
      else setLocalError(message);
    };
    if (oversizedRecovery(drafts).length && !allowRaw) {
      setRawExport(true);
      reportError(
        "A draft exceeds normal recovery limits. Keep this tab open. Choose Export raw recovery chunks to preserve its complete JSON; chunks require reassembly and are not a normal recovery import.",
      );
      return;
    }
    try {
      for (const file of recoveryFiles(
        drafts,
        controller.getSnapshot().head!.workspaceId,
      ))
        download(file.content, file.name);
      reportError("");
      setRawExport(false);
    } catch (error) {
      reportError(errorMessage(error));
    }
  };
  const exportRecovery = () => downloadRecovery(false);

  const requestWorkspaceReview = (
    source:
      | {
          kind: "replace";
          incoming: CareerDocument;
          versions?: IncomingVersion[];
          section: "workspace" | "sample";
          filename?: string;
        }
      | { kind: "import" }
      | { kind: "restore"; generation?: number },
    signal?: AbortSignal,
  ) => {
    const { index, destination } = route.current;
    const origin = settingsPanel(destination);
    if (origin !== "data" && origin !== "account" && origin !== null) return;
    if (origin === null && source.kind !== "restore") return;
    const job = new AbortController();
    replacementJob.current?.abort();
    if (!signal) importJob.current?.abort();
    replacementJob.current = job;
    const isCurrent = () =>
      !job.signal.aborted &&
      !signal?.aborted &&
      route.current.index === index &&
      route.current.destination === destination;
    const reportError = (message: string) => {
      if (origin === "data") {
        const section =
          source.kind === "replace" ? source.section : "workspace";
        setDataError(message ? { section, message } : null);
      } else setLocalError(message);
    };
    if (origin === "data") setLocalError("");
    reportError("");
    resolveTargets(controller.navigationTargets(), () => {
      if (!isCurrent()) return;
      const { head, durable, storageMode } = controller.getSnapshot();
      if (!head || !durable || storageMode === "session") {
        reportError(
          storageMode === "session"
            ? "Return to durable saving before replacing or restoring the workspace."
            : "Durable saving is unavailable. Reload before replacing the workspace.",
        );
        return;
      }
      void (async () => {
        const guest =
          source.kind === "import" ? await readGuestPackage() : undefined;
        const incoming =
          source.kind === "replace" ? source.incoming : guest?.document;
        const versions =
          source.kind === "replace" ? source.versions : guest?.versions;
        if (source.kind === "import" && !incoming)
          throw new Error("No workspace is saved in this browser as a guest.");
        if (!isCurrent()) return;
        const previous = await controller.previous();
        if (!isCurrent()) return;
        const matchesPrevious =
          previous?.workspaceId === head.workspaceId &&
          previous.generation === head.generation - 1;
        if (
          source.kind === "restore" &&
          (!matchesPrevious ||
            (source.generation !== undefined &&
              source.generation !== head.generation))
        ) {
          setPreviousRetry((retry) => retry + 1);
          void controller.refresh();
          throw new Error(
            "The previous workspace is no longer available for this replacement.",
          );
        }
        if (
          !sameWorkspaceRevision(controller.getSnapshot().head, head) ||
          (previous && !matchesPrevious)
        ) {
          await controller.refresh();
          throw new Error(
            "Saved content changed while opening the review. Open it again to review the current workspace.",
          );
        }
        const collections = await controller.collections();
        if (!isCurrent()) return;
        if (source.kind === "restore" && previous) {
          setReview({ head, collections, kind: "restore", previous });
        } else if (source.kind !== "restore" && incoming) {
          setReview({
            head,
            collections,
            kind: source.kind,
            incoming,
            versions: versions?.length ? versions : undefined,
            filename: source.kind === "replace" ? source.filename : undefined,
          });
        }
        setReviewFailure(null);
      })().catch((error: unknown) => {
        if (isCurrent()) reportError(errorMessage(error));
      });
    });
  };

  const retryUnconfirmed =
    reviewFailure?.reason === "offline" ||
    reviewFailure?.reason === "uncertain";
  const reviewedCopyUnavailable =
    review?.kind === "restore" &&
    !retryUnconfirmed &&
    (state.head?.workspaceId !== review.head.workspaceId ||
      state.head.generation !== review.head.generation ||
      (previousAvailability &&
        !previousAvailability.error &&
        !sameWorkspaceRevision(retained ?? null, review.previous)));
  const staleReview = Boolean(
    review &&
    (reviewedCopyUnavailable ||
      reviewFailure?.reason === "conflict" ||
      reviewFailure?.reason === "replaced" ||
      (!retryUnconfirmed && !sameWorkspaceRevision(state.head, review.head))),
  );
  const closeReplacementToast = () => {
    if (replacementToast.current) toast.close(replacementToast.current.id);
    replacementToast.current = null;
  };
  // Restores the retained workspace straight from the toast, with the same identity
  // and revision checks as the restore review; failures never replay the request.
  const undoReplacement = (workspaceId: string, generation: number) => {
    const failed = (description: string) =>
      toast.add({
        type: "error",
        title: "Could not undo the replacement",
        description: `${description} Use Undo replacement in Settings › Data to review it.`,
      });
    resolveTargets(controller.navigationTargets(), () => {
      void (async () => {
        const { head, durable, storageMode } = controller.getSnapshot();
        if (
          !head ||
          head.workspaceId !== workspaceId ||
          head.generation !== generation
        )
          return failed(PREVIOUS_WORKSPACE_UNAVAILABLE);
        if (!durable || storageMode === "session")
          return failed(
            "Return to durable saving before restoring the workspace.",
          );
        const previous = await controller.previous();
        if (
          previous?.workspaceId !== workspaceId ||
          previous.generation !== generation - 1 ||
          !sameWorkspaceRevision(controller.getSnapshot().head, head)
        ) {
          setPreviousRetry((retry) => retry + 1);
          void controller.refresh();
          return failed(PREVIOUS_WORKSPACE_UNAVAILABLE);
        }
        const result = await controller.replace(head);
        if (!result.ok) {
          if (
            result.reason === "conflict" ||
            result.reason === "replaced" ||
            result.reason === "invalid"
          ) {
            setPreviousRetry((retry) => retry + 1);
            void controller.refresh();
          }
          return failed(result.message);
        }
        announceReplacement(workspaceId, generation + 1, true, true);
      })().catch((error: unknown) => failed(errorMessage(error)));
    });
  };
  const announceReplacement = (
    workspaceId: string,
    generation: number,
    restored: boolean,
    leaveSettings: boolean,
  ) => {
    closeReplacementToast();
    if (leaveSettings) setReplacementLanding((count) => count + 1);
    if (restored) {
      toast.add({ type: "success", title: "Previous workspace restored" });
      return;
    }
    const id = toast.add({
      type: "success",
      title: "Workspace replaced",
      timeout: 15_000,
      actionProps: {
        children: (
          <>
            <Undo2 data-icon="inline-start" aria-hidden="true" />
            Undo
          </>
        ),
        onClick: () => {
          closeReplacementToast();
          undoReplacement(workspaceId, generation);
        },
      },
      onClose: () => {
        if (replacementToast.current?.id === id)
          replacementToast.current = null;
      },
    });
    replacementToast.current = { id, workspaceId, generation };
  };
  const confirmWorkspaceReview = async () => {
    if (!review || staleReview) return;
    const restored = review.kind === "restore";
    setReplacementProgress("");
    const result = await controller.replace(
      review.head,
      review.kind === "restore" ? undefined : review.incoming,
      review.kind === "import" ? "import" : "replace",
      {
        collections: review.collections,
        ...(review.kind !== "restore" && review.versions
          ? {
              versions: review.versions,
              progress: (done, total) =>
                setReplacementProgress(
                  `Uploading private versions… ${done} of ${total}`,
                ),
            }
          : {}),
      },
    );
    if (!result.ok) {
      setReviewFailure(result);
      if (
        result.reason === "conflict" ||
        result.reason === "replaced" ||
        (restored && result.reason === "invalid")
      ) {
        setPreviousRetry((retry) => retry + 1);
        void controller.refresh();
      }
      return;
    }
    setReview(null);
    announceReplacement(
      review.head.workspaceId,
      review.head.generation + 1,
      restored,
      true,
    );
  };

  const importFile = async (
    source: File | ((signal: AbortSignal) => Promise<File>),
    section: "workspace" | "sample",
  ) => {
    const chosen = typeof source === "function" ? null : source;
    setWorkspaceImport(chosen && { file: chosen });
    const { index, destination } = route.current;
    importJob.current?.abort();
    replacementJob.current?.abort();
    const job = new AbortController();
    importJob.current = job;
    setImportPending(null);
    const isCurrent = () =>
      !job.signal.aborted &&
      route.current.index === index &&
      route.current.destination === destination;
    const progress = setTimeout(() => {
      if (isCurrent()) setImportPending(section);
    }, 500);
    try {
      const file =
        typeof source === "function" ? await source(job.signal) : source;
      if (!isCurrent()) return;
      // The worker applies the 4-MiB ceiling to workspace-only files.
      if (file.size > VERSION_BACKUP_BYTES)
        throw new Error("Import exceeds its byte limit.");
      const envelope = await importPortable(file, "workspace", job.signal);
      if (!isCurrent()) return;
      setLocalError("");
      setDataError(null);
      setWorkspaceImport(null);
      if (envelope.format === "verso.recovery") return;
      requestWorkspaceReview(
        {
          kind: "replace",
          incoming: envelope.document,
          versions: envelope.versions,
          section,
          filename: chosen?.name,
        },
        job.signal,
      );
    } catch (error) {
      if (!isCurrent()) return;
      const message = errorMessage(error);
      if (chosen) setWorkspaceImport({ file: chosen, error: message });
      else setDataError({ section, message });
    } finally {
      clearTimeout(progress);
      if (importJob.current === job) setImportPending(null);
    }
  };
  const cancelWorkspaceImport = () => {
    importJob.current?.abort();
    setImportPending(null);
    setWorkspaceImport(null);
  };
  /** Import draft files in order; one failure leaves the others to continue. */
  const importDrafts = async (files: File[], retried?: string) => {
    const { index, destination } = route.current;
    importJob.current?.abort();
    replacementJob.current?.abort();
    const batch = new AbortController();
    importJob.current = batch;
    setImportPending(null);
    setLocalError("");
    setDataError(null);
    const entries = files.map((file): DraftImport => ({
      id: crypto.randomUUID(),
      file,
      job: new AbortController(),
      status: "waiting",
    }));
    // A superseded batch still reports the write it cannot interrupt.
    setDraftImports((previous) =>
      retried
        ? previous.flatMap((item) => (item.id === retried ? entries : [item]))
        : [...previous.filter(({ status }) => status === "saving"), ...entries],
    );
    const update = (id: string, change: Partial<DraftImport>) =>
      setDraftImports((previous) =>
        previous.map((item) =>
          item.id === id ? { ...item, ...change } : item,
        ),
      );
    for (const { id, file, job } of entries) {
      const signal = AbortSignal.any([batch.signal, job.signal]);
      const isCurrent = () =>
        !signal.aborted &&
        route.current.index === index &&
        route.current.destination === destination;
      let writing = false;
      try {
        if (!isCurrent()) {
          update(id, { status: "stopped" });
          continue;
        }
        update(id, { status: "reading" });
        const kind = await recoveryFileKind(file);
        if (kind === "manifest") {
          update(id, { status: "manifest" });
          continue;
        }
        if (kind === "raw")
          throw new Error(
            "This is a raw recovery chunk. Reassemble its chunks instead of importing it.",
          );
        const envelope = await importPortable(file, "recovery", signal);
        if (!isCurrent()) {
          update(id, { status: "stopped" });
          continue;
        }
        if (envelope.format !== "verso.recovery") continue;
        writing = true;
        update(id, { status: "saving" });
        await controller.importRecovery(envelope.drafts);
        update(id, { status: "done" });
      } catch (error) {
        if (signal.aborted && !writing) update(id, { status: "stopped" });
        else
          update(id, {
            status: "stopped",
            error: errorMessage(error),
            // Repeating a partial import would duplicate the drafts already added.
            retryable: !writing,
          });
      }
    }
  };
  const removeDraftImport = (id: string) =>
    setDraftImports((previous) => previous.filter((item) => item.id !== id));
  const loadSample = async () => {
    setLoadingSample(true);
    setLocalError("");
    setDataError(null);
    try {
      await importFile(async (signal) => {
        const response = await fetch("/examples/alex-morgan.schema-2.json", {
          signal,
        });
        if (!response.ok)
          throw new Error(
            "Sample workspace could not be loaded. Please try again.",
          );
        return new File([await response.blob()], "alex-morgan.schema-2.json", {
          type: "application/json",
        });
      }, "sample");
    } finally {
      setLoadingSample(false);
    }
  };
  if (!state.ready || !documentValue)
    return (
      <main>
        <BrandLoading message="Opening saved workspace…" />
      </main>
    );
  if (state.blocked)
    return (
      <BlockedWorkspace
        owner={account ? "account" : "guest"}
        state={{ ...state, blocked: state.blocked }}
        controller={controller}
        onDeleted={() =>
          toast.add({
            type: "success",
            title: "Workspace data deleted",
            description: "You're starting fresh.",
          })
        }
      />
    );
  const selectedSection = documentValue.sections.find(
    (section) => `list/${section.id}` === destination,
  );

  const scope =
    destination === "backups" ? "backups" : (state.draft?.scope ?? destination);
  const comparingResumes = isResumeComparison(destination);
  const versionRoute = versionComparison(destination);
  const versionResume =
    versionRoute &&
    documentValue.resumes.find((resume) => resume.id === versionRoute.resumeId);
  const comparing = comparingResumes || Boolean(versionRoute);
  const libraryKind = libraryDestinationKind(destination);
  const libraryDestination = libraryKind !== null;
  const careerDetailsChild =
    /^(?:(?:profile|summary|sections)$|(?:list|entry|entries|section|new-section|new-entry|language-evidence|career-update)\/)/.test(
      destination,
    );
  const scopeId = comparing ? "" : scope.split("/")[1];
  // These forms are their own page, so Save and Cancel keep them open.
  const staysOpen =
    /^(?:(?:profile|summary)$|(?:section|resume-details)\/)/.test(scope);
  // Creating a test or certificate always returns to its language entry.
  const evidenceReturn = scope.startsWith("language-evidence/")
    ? (state.draft?.values as { languageEntryId?: unknown } | undefined)
        ?.languageEntryId
    : undefined;
  const entrySection = libraryDestination
    ? undefined
    : documentValue.sections.find((section) =>
        section.entries.some((entry) => entry.id === scopeId),
      );
  const contextSection = libraryDestination
    ? undefined
    : (selectedSection ??
      entrySection ??
      documentValue.sections.find((section) => section.id === scopeId));
  const openEntry = scope.startsWith("entry/")
    ? entrySection?.entries.find((entry) => entry.id === scopeId)
    : undefined;
  const formArchive = state.draft
    ? archiveBarrier(documentValue, state.draft.scope, state.draft.values)
    : undefined;
  const orderDraft = state.orderDraft;
  const listSection =
    selectedSection ??
    entrySection ??
    (scope.startsWith("entries/") ? contextSection : undefined);
  const validOrderDraft =
    orderDraft?.scope === `entries/${listSection?.id}` &&
    Array.isArray(orderDraft.values) &&
    orderDraft.values.every((id) => typeof id === "string")
      ? orderDraft
      : null;
  const missingDestination = !destinationExists(
    documentValue,
    destination,
    state.draft?.values !== null ? state.draft?.scope : undefined,
  );
  const title =
    destination === "library"
      ? "Library"
      : destination === "presets"
        ? "Layout presets"
        : destination.startsWith("preset/")
          ? "Layout preset"
          : destination === "resumes"
            ? "Resumes"
            : comparingResumes
              ? "Compare resumes"
              : versionRoute
                ? "Compare versions"
                : activeResume
                  ? activeResume.name || "Untitled resume"
                  : scope.startsWith("career-update/")
                    ? "Career details"
                    : scope === "profile"
                      ? "Profile"
                      : scope === "summary"
                        ? "Summary"
                        : scope === "languages"
                          ? "Content languages"
                          : scope === "backups"
                            ? "Backups & settings"
                            : scope === "sections"
                              ? "Section order"
                              : scope.startsWith("selection/")
                                ? "Resume content & order"
                                : contextSection
                                  ? contextSection.name || contextSection.kind
                                  : "Career details · Overview";
  const iconKind =
    scope === "profile"
      ? "profile"
      : scope === "summary"
        ? "summary"
        : contextSection?.kind;
  const propertiesDraft =
    scope.startsWith("section/") || scope.startsWith("new-section/")
      ? sectionPropertiesSchema.safeParse(state.draft?.values)
      : null;
  const formIconKind = propertiesDraft?.success
    ? propertiesDraft.data.kind
    : iconKind;
  const formIcon = propertiesDraft?.success
    ? propertiesDraft.data.icon
    : contextSection?.icon;
  const formTitle = scope.startsWith("career-update/")
    ? "Career update"
    : scope.startsWith("resume-layout/")
      ? "Resume layout"
      : scope.startsWith("preset/")
        ? "Layout preset"
        : scope.startsWith("language-evidence/")
          ? "New test or certificate"
          : scope.startsWith("resume-content/")
            ? "Resume content & order"
            : scope.startsWith("resume-wording/")
              ? "Resume wording"
              : scope === "profile"
                ? "Your profile"
                : scope === "summary"
                  ? "Summary"
                  : scope.startsWith("entry/")
                    ? "Entry details"
                    : scope.startsWith("entries/") || scope === "sections"
                      ? "Order"
                      : scope.startsWith("section/") ||
                          scope.startsWith("new-section/")
                        ? "Section details"
                        : title;

  /** Resolve the language draft, then open one transaction that creates a
   * certification and attaches it. A language that was never saved stops here. */
  const createEvidence = (languageEntryId: string) =>
    resolveTargets(controller.navigationTargets(), () => {
      const head = controller.getSnapshot().head?.document;
      const owner = head?.sections.some(
        (section) =>
          section.kind === "languages" &&
          section.entries.some((entry) => entry.id === languageEntryId),
      );
      const target = head?.sections.find(
        (section) =>
          section.kind === "certifications" &&
          !section.archived &&
          section.entries.length < 300,
      );
      if (!owner || !target) {
        setLocalError(
          owner
            ? "Add a Certifications section before creating a test or certificate."
            : "Save the language before adding a test or certificate.",
        );
        return;
      }
      setLocalError("");
      const entry = createEntry("certifications");
      navigate(`language-evidence/${entry.id}`, {
        languageEntryId,
        sectionId: target.id,
        attachmentId: crypto.randomUUID(),
        entry,
      });
    });

  /** Announce a preset applied to the open draft until that draft is saved or discarded. */
  const notePreset = (scope: string, name: string) => {
    const draft = controller.getSnapshot().draft;
    setPresetNotice(
      draft?.scope === scope ? { scope, name, draftId: draft.draftId } : null,
    );
  };

  const capturePreset = () =>
    resolveTargets(controller.navigationTargets(), () => {
      const current = controller
        .getSnapshot()
        .head?.document.resumes.find((item) => item.id === activeResume?.id);
      if (!current) return;
      const item = {
        id: crypto.randomUUID(),
        name: `${current.name || "Untitled resume"} appearance`.slice(0, 500),
        template: current.template,
        layout: layoutAppearance(
          current.layout,
          controller.getSnapshot().head!.document.sections,
        ),
      };
      navigate(`preset/${item.id}`, item);
    });

  const reviewLayoutAsDefaults = (resumeId: string) => {
    const next = "settings/defaults";
    const generation = controller.getSnapshot().head?.generation;
    resolveTargets(routeTargets(next), () => {
      const head = controller.getSnapshot().head;
      const resume = head?.document.resumes.find(
        (item) => item.id === resumeId,
      );
      if (!head || head.generation !== generation || !resume) {
        setLocalError(
          "This resume is unavailable. Open a saved resume to use its layout.",
        );
        return;
      }
      setLocalError("");
      const appearance = layoutAppearance(
        resume.layout,
        head.document.sections,
      );
      const matches = sameAppearance(appearance, head.document.defaults);
      navigate(next, matches ? undefined : appearance);
      // Settings opens without a draft; say why there is nothing to Save.
      if (matches)
        toast.add({
          type: "info",
          title: `${resume.name || "Untitled resume"}’s saved layout already matches Resume defaults`,
        });
    });
  };

  /** Resolve drafts and load copied appearance into an uncommitted Layout scope.
   * @param presetId Saved appearance to recheck after resolving drafts.
   * @param resumeId Explicitly selected target resume to recheck before navigation.
   * @param complete Called after loading, or with an error if either record is unavailable; canceled navigation does not call it.
   * @returns Nothing; loading changes only the recoverable draft, never committed content or history.
   * @example loadLibraryPreset(preset.id, resume.id, error => setLocalError(error ?? ""))
   */
  const loadLibraryPreset = (
    presetId: string,
    resumeId: string,
    complete: (error?: string) => void,
  ): void => {
    resolveTargets(controller.navigationTargets(), () => {
      const document = controller.getSnapshot().head?.document;
      const preset = document?.presets.find((item) => item.id === presetId);
      const resume = document?.resumes.find((item) => item.id === resumeId);
      if (!document || !preset || !resume) {
        complete(
          "The preset or resume is unavailable. Choose an available record and try again.",
        );
        return;
      }
      const next = `resume-layout/${resume.id}`;
      const layout = layoutFromPreset(
        preset.layout,
        document.sections,
        resume.layout,
      );
      const changed = !sameLayout(layout, resume.layout);
      navigate(next, changed ? layout : undefined);
      if (changed) notePreset(next, preset.name || "Untitled preset");
      setLibraryEditorRequest({});
      complete();
    });
  };
  const libraryCommand = async (
    scope: string,
    values: unknown,
    reviewed: unknown,
  ): Promise<boolean> => {
    for (const target of controller.navigationTargets()) {
      if (controller.isDirty(target)) return false;
      if ((await controller.cancel(target)).kind !== "discarded") return false;
    }
    const saved = await controller.command(scope, values, reviewed);
    if (saved) navigate("presets");
    else navigate(scope);
    return saved;
  };
  const currentRecordDocument = () =>
    controller.getSnapshot().head?.document ?? documentValue;
  const recordOwner = (target: CareerRecordTarget, saved: CareerDocument) =>
    saved.sections.find((section) =>
      target.kind === "section"
        ? section.id === target.id
        : section.entries.some((entry) => entry.id === target.id),
    );
  const focusCareerAction = (
    target: CareerRecordTarget,
    previous: CareerDocument,
    action: "archive" | "delete" | "restore" | "cancel",
  ) => {
    const owner = recordOwner(target, previous);
    const destination = route.current.destination;
    const [kind, id] = destination.split("/");
    const ownsOpen =
      target.kind === "entry"
        ? kind === "entry" && id === target.id
        : !!owner &&
          ((["list", "section", "entries", "new-entry"].includes(kind) &&
            id === owner.id) ||
            (kind === "entry" &&
              owner.entries.some((entry) => entry.id === id)));
    if (ownsOpen && (action === "delete" || action === "archive")) {
      document
        .querySelector<HTMLButtonElement>(
          '[data-mobile="true"][data-sidebar="sidebar"] button[aria-label="Close navigation"]',
        )
        ?.click();
      navigate(
        target.kind === "section" ? "overview" : `list/${owner?.id}`,
        undefined,
        undefined,
        action === "delete",
      );
      return;
    }
    // Let the menu/dialog unmount and release focus before choosing the destination.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (
          action === "restore" &&
          ((target.kind === "entry" && ownsOpen) ||
            destination === `section/${target.id}`)
        ) {
          document
            .querySelector<HTMLElement>("[data-editing-form-heading]")
            ?.focus({ preventScroll: true });
          return;
        }
        const drawer = document.querySelector<HTMLElement>(
          '[data-mobile="true"][data-sidebar="sidebar"]',
        );
        const main = document.querySelector("[data-workspace-scroll]");
        const navigation = document.querySelector(
          '[role="navigation"][aria-label="Workspace navigation"]:not([hidden])',
        );
        const surface = drawer?.getClientRects().length ? drawer : main;
        const available = (
          selector: string,
          root: ParentNode | null = surface,
        ) =>
          Array.from(root?.querySelectorAll<HTMLElement>(selector) ?? []).find(
            (element) =>
              element.getClientRects().length && !element.closest("[inert]"),
          );
        const sectionControl = (selector: string) =>
          available(selector) ?? available(selector, navigation);
        const row = (id: string) => {
          const selector = `[data-career-row="${CSS.escape(id)}"]`;
          return target.kind === "section"
            ? sectionControl(selector)
            : available(selector);
        };
        const saved =
          target.kind === "section"
            ? previous.sections
            : (owner?.entries ?? []);
        const index = saved.findIndex(({ id }) => id === target.id);
        const adjacent = [
          ...saved.slice(index + 1),
          ...saved.slice(0, index).reverse(),
        ];
        // An archived section keeps its row; an archived entry may be filtered out.
        const keepRow =
          action === "restore" ||
          action === "cancel" ||
          (action === "archive" && target.kind === "section");
        const selected =
          (keepRow ? row(target.id) : null) ??
          adjacent.map(({ id }) => row(id)).find(Boolean) ??
          (owner && available(`[id="archived-${CSS.escape(owner.id)}"]`)) ??
          sectionControl('[data-sidebar-collection="Career details"] button') ??
          available("[data-workspace-heading]", main);
        selected?.focus();
      }),
    );
  };
  const toggleRecordArchive = (target: CareerRecordTarget) => {
    const previous = currentRecordDocument();
    const owner = recordOwner(target, previous);
    const entry = owner?.entries.find(({ id }) => id === target.id);
    const record = target.kind === "section" ? owner : entry;
    if (!record) return;
    const restoring = record.archived;
    const run = () => {
      void controller.setRecordArchived(target, !restoring).then((saved) => {
        if (saved) {
          reopenForm();
          focusCareerAction(
            target,
            previous,
            restoring ? "restore" : "archive",
          );
        }
      });
    };
    if (restoring) run();
    else resolveTargets(controller.navigationTargets(), run);
  };
  const duplicateCareerEntry = (section: CareerSection, entry: CareerEntry) => {
    if (section.archived || entry.archived || section.entries.length >= 300)
      return;
    const copy = duplicateEntry(entry);
    navigate(`new-entry/${section.id}/${copy.id}`, copy);
  };
  const prepareDeleteReview = async (
    target: CareerRecordTarget,
    notice = "",
  ) => {
    const version = ++deleteReviewVersion.current;
    setDeleteReview({ target, notice });
    try {
      const head = controller.getSnapshot().head;
      const review =
        head && (await reviewRecordDeletion(head, target, crypto.randomUUID()));
      if (version !== deleteReviewVersion.current) return;
      const durable = ["account", "durable"].includes(
        controller.getSnapshot().storageMode,
      );
      setDeleteReview(
        review
          ? {
              target,
              notice: durable ? notice : "Delete requires a durable workspace.",
              impact: review.impact,
              attempt: durable
                ? {
                    request: review.request,
                    sectionId: review.impact.sectionId,
                    inverse: review.request.undo ? review.inverse : undefined,
                  }
                : undefined,
            }
          : { target, notice: "Record unavailable." },
      );
    } catch (error) {
      if (version === deleteReviewVersion.current)
        setDeleteReview({ target, notice: errorMessage(error) });
    }
  };
  const startRecordDelete = (target: CareerRecordTarget) => {
    if (controller.getSnapshot().recordDeletion) {
      setRecordRecoveryClosed(false);
      return;
    }
    resolveTargets(controller.navigationTargets(), () => {
      reopenForm();
      void prepareDeleteReview(target);
    });
  };
  const confirmRecordDelete = async () => {
    const reviewed = deleteReview?.attempt;
    const head = controller.getSnapshot().head;
    if (!reviewed || !head || deleteReview.busy) return;
    const { target, operationId } = reviewed.request;
    setDeleteReview({ ...deleteReview, busy: true });
    try {
      const next = await reviewRecordDeletion(head, target, operationId);
      if (
        !next ||
        next.request.review !== reviewed.request.review ||
        next.request.undo !== reviewed.request.undo ||
        next.request.workspaceId !== reviewed.request.workspaceId ||
        next.request.generation !== reviewed.request.generation
      ) {
        await prepareDeleteReview(
          target,
          "The saved impact changed. Review it again before deleting.",
        );
        return;
      }
      const outcome = await controller.deleteCareerRecord({
        request: next.request,
        sectionId: next.impact.sectionId,
        inverse: next.request.undo ? next.inverse : undefined,
      });
      if (outcome === "review") {
        await prepareDeleteReview(
          target,
          controller.getSnapshot().error ||
            "The saved impact changed. Review it again before deleting.",
        );
      } else {
        setDeleteReview(null);
        setRecordRecoveryClosed(false);
        if (outcome === "committed")
          focusCareerAction(target, head.document, "delete");
      }
    } catch (error) {
      setDeleteReview({ ...deleteReview, notice: errorMessage(error) });
    }
  };
  const resolveRecordDelete = async (action: "check" | "retry" | "retire") => {
    const pending = controller.getSnapshot().recordDeletion;
    if (!pending) return;
    const previous = currentRecordDocument();
    const outcome = await controller.settleRecordDeletion(pending, action);
    if (outcome === "committed")
      focusCareerAction(pending.request.target, previous, "delete");
    if (outcome === "review" && action !== "retire")
      await prepareDeleteReview(
        pending.request.target,
        "Review the current record before confirming another Delete.",
      );
  };
  const pendingDelete =
    state.recordDeletion && !recordRecoveryClosed ? state.recordDeletion : null;
  const deleteTarget = pendingDelete?.request.target ?? deleteReview?.target;
  const deleteLabel = deleteTarget?.kind ?? "record";
  const guardedDraft =
    guard?.targets[0] === "order" ? state.orderDraft : state.draft;
  const guardArchive =
    guard && guardedDraft
      ? archiveBarrier(documentValue, guardedDraft.scope, guardedDraft.values)
      : undefined;
  const careerActions: CareerActions = {
    busy: state.saving,
    addSection: () =>
      resolveTargets(controller.navigationTargets(), () => {
        navigate("overview");
        setAddingSection(true);
      }),
    createEntry: (sectionId, open) => {
      const { head, saving } = controller.getSnapshot();
      const section = head?.document.sections.find(
        ({ id }) => id === sectionId,
      );
      if (
        !section ||
        section.archived ||
        saving ||
        section.entries.length >= 300
      )
        return;
      const entry = createEntry(section.kind);
      open(`new-entry/${sectionId}/${entry.id}`, entry);
    },
    toggleSectionArchived: (id) => toggleRecordArchive({ kind: "section", id }),
    deleteSection: (id) => startRecordDelete({ kind: "section", id }),
    createLibraryItem: () => {
      const document = controller.getSnapshot().head!.document;
      if (controller.getSnapshot().saving || document.presets.length >= 100)
        return;
      const preset = {
        id: crypto.randomUUID(),
        name: "",
        template: CAREER_TEMPLATE,
        layout: structuredClone(appLayoutDefaults),
      };
      navigate(`preset/${preset.id}`, preset);
    },
    manageWithAi: (sectionId) =>
      sectionId ? openCareerAi("share", undefined, sectionId) : openCareerAi(),
  };
  const addResume = () =>
    resolveTargets(controller.navigationTargets(), () => {
      navigate("resumes");
      setAddingResume(true);
    });
  const { create: createResume, compare: compareResumes } =
    resumeCollectionActions(documentValue, state.saving);
  const recoveryLabel = (draft: CareerDraft): string => {
    const [kind, id] = draft.scope.split("/");
    const values = draft.values as { name?: unknown } | null;
    const name = typeof values?.name === "string" ? values.name.trim() : "";
    const section = documentValue.sections.find((item) => item.id === id);
    if (kind === "entries") return `${section?.name || "Section"} entry order`;
    if (kind === "section" || kind === "new-section")
      return section?.name || name || "a new section";
    if (kind === "entry" || kind === "new-entry") {
      const entry = documentValue.sections
        .flatMap((item) => item.entries)
        .find((entry) => entry.id === id);
      if (entry) return careerEntryLabel(entry, contentLanguage);
      const parsed = entrySchema.safeParse(draft.values);
      return parsed.success
        ? careerEntryLabel(parsed.data, contentLanguage)
        : name || "an unsaved entry";
    }
    if (kind.startsWith("resume") || kind === "selection") {
      const resume = documentValue.resumes.find((item) => item.id === id);
      const part = (
        {
          "resume-wording": "Wording",
          "resume-details": "Properties",
          "resume-layout": "Layout",
          "resume-content": "Content & order",
          selection: "Content & order",
        } as Record<string, string>
      )[kind];
      return [resume?.name || name || "an untitled resume", part]
        .filter(Boolean)
        .join(" · ");
    }
    if (kind === "preset") return name || "a layout preset";
    return (
      (
        {
          "language-evidence": "a new test or certificate",
          "career-update": "a Career update from your AI",
          profile: "Profile",
          summary: "Summary",
          languages: "Content languages",
          defaults: "Resume defaults",
          sections: "Section order",
        } as Record<string, string>
      )[kind] ?? "this form"
    );
  };
  const restoreRecovery = (draft: CareerDraft) => {
    const restore = () => {
      controller.restore(draft);
      const activeForm = controller.getSnapshot().draft;
      navigate(
        draft.scope.startsWith("entries/") && activeForm
          ? activeForm.scope
          : draft.scope,
      );
    };
    const target: CareerDraftTarget = draft.scope.startsWith("entries/")
      ? "order"
      : "form";
    const activeForm = controller.getSnapshot().draft;
    const relatedSection = documentValue.sections.find((section) =>
      section.entries.some(
        (entry) => activeForm?.scope === `entry/${entry.id}`,
      ),
    );
    const targets =
      draft.scope === `entries/${relatedSection?.id}`
        ? [target]
        : [...new Set([...controller.navigationTargets(draft.scope), target])];
    resolveTargets(targets, restore);
  };
  const restoredDraft = state.draft
    ? state.recovery.find((draft) => draft.draftId === state.draft?.draftId)
    : undefined;
  const editingScope = destinationScope(view.destination);
  const reviewScope = inlineOrderReview ?? editingScope;
  const reviewTarget = reviewScope?.startsWith("entries/") ? "order" : "form";
  const reviewEditor =
    reviewTarget === "order" ? state.orderDraft : state.draft;
  const storedDraft =
    reviewScope &&
    !resolvedRecoveryScopes.includes(reviewScope) &&
    (!reviewEditor ||
      (reviewEditor.scope === reviewScope &&
        !controller.hasPreviewDraft(reviewEditor))) &&
    (inlineOrderReview || reviewEditor)
      ? recoveryForScope(state.recovery, reviewScope, reviewEditor?.draftId)
      : null;
  const savedRecoveryValues = storedDraft
    ? readScope(documentValue, storedDraft.scope)
    : undefined;
  const beforeEntryReorder = () => {
    const current = controller.getSnapshot();
    if (current.saving || storedDraft || !listSection || listSection.archived)
      return false;
    const scope = `entries/${listSection.id}`;
    if (
      !current.orderDraft &&
      !resolvedRecoveryScopes.includes(scope) &&
      recoveryForScope(current.recovery, scope)
    ) {
      setInlineOrderReview(scope);
      return false;
    }
    return true;
  };
  const recoveryParent = (draft: CareerDraft, doc: CareerDocument): string => {
    const [kind, id] = draft.scope.split("/");
    if (kind === "defaults" || kind === "languages") return "settings/data";
    if (kind === "preset") return "presets";
    if (kind.startsWith("resume") || kind === "selection")
      return doc.resumes.some((resume) => resume.id === id)
        ? `resume-overview/${id}`
        : "resumes";
    if (kind === "language-evidence") {
      const parent = (draft.values as { languageEntryId?: unknown } | null)
        ?.languageEntryId;
      const section = doc.sections.find((section) =>
        section.entries.some((entry) => entry.id === parent),
      );
      return section ? `list/${section.id}` : "overview";
    }
    const section =
      kind === "entry"
        ? doc.sections.find((section) =>
            section.entries.some((entry) => entry.id === id),
          )
        : doc.sections.find((section) => section.id === id);
    return section ? `list/${section.id}` : "overview";
  };
  const dismissRecovery = async (draft: CareerDraft) => {
    if (inlineOrderReview) {
      setInlineOrderReview(null);
      return;
    }
    if (
      reviewEditor &&
      (await controller.cancel(reviewTarget)).kind !== "discarded"
    )
      return;
    if (route.current.destination === view.destination)
      navigate(
        recoveryParent(
          draft,
          controller.getSnapshot().head?.document ?? documentValue,
        ),
        undefined,
        undefined,
        true,
      );
  };
  const recoveryDialog = storedDraft && (
    <DraftRecoveryDialog
      key={reviewScope}
      draft={storedDraft}
      document={documentValue}
      language={contentLanguage}
      name={recoveryLabel(storedDraft)}
      subject={
        (storedDraft.scope.startsWith("entry/") ||
          storedDraft.scope.startsWith("new-entry/")) &&
        contextSection
          ? contextSection.kind === "experience"
            ? "this experience"
            : `this ${CAREER_TERMS[contextSection.kind].entry}`
          : undefined
      }
      saved={savedRecoveryValues != null}
      saving={state.saving}
      onDismiss={() => void dismissRecovery(storedDraft)}
      onContinue={async (draft) => {
        const recovery = await controller.reloadRecovery();
        if (route.current.destination !== view.destination) return;
        const current =
          recovery &&
          recoveryForScope(
            recovery,
            reviewScope ?? draft.scope,
            reviewEditor?.draftId,
          );
        if (recovery && (!current || !matchesDraftVersion(draft, current)))
          return;
        if (controller.restore(draft, true)) setInlineOrderReview(null);
      }}
      onDiscard={async (draft) => {
        await controller.refresh("local");
        if (route.current.destination !== view.destination)
          return "unconfirmed";
        const result = await controller.discardRecovery(draft);
        if (
          result !== "discarded" ||
          route.current.destination !== view.destination
        )
          return result;
        const head = controller.getSnapshot().head;
        if (head && readScope(head.document, draft.scope) != null) {
          setResolvedRecoveryScopes((scopes) => [
            ...scopes,
            reviewScope ?? draft.scope,
          ]);
          setInlineOrderReview(null);
          if (reviewEditor)
            controller.open(reviewEditor.scope, reviewTarget, true);
        } else await dismissRecovery(draft);
        return result;
      }}
    />
  );
  const uncertainSave =
    state.saveStatus.kind === "failed" &&
    state.saveStatus.reason === "uncertain";
  const proposalResume =
    aiFlow &&
    aiFlow.generation === state.head?.generation &&
    aiFlow.workspaceId === state.head.workspaceId
      ? documentValue.resumes.find(({ id }) => id === aiFlow.resumeId)
      : undefined;
  const proposalDraft =
    state.draft?.scope === `resume-wording/${proposalResume?.id}`
      ? state.draft
      : null;
  const proposalOverrides =
    careerDocumentSchema.shape.resumes.element.shape.overrides;
  /** Show a flow state, preparing files only while a sharing step is on screen. */
  const showAiFlow = (next: AiReviewFlow) => {
    setAiFlow(next);
    if (!next.open) aiReview.close();
    else if (
      next.resumeId &&
      !next.picking &&
      (next.step === "share" || next.step === "send") &&
      aiReview.view.kind === "closed"
    )
      aiReview.open(next.resumeId, next.id);
  };
  const changeAiFlow = (change: Partial<AiReviewFlow>) => {
    if (aiFlow) showAiFlow({ ...aiFlow, ...change });
  };
  /** Discard the current review and its proposal, then close or start another. */
  const leaveAiFlow = (leave: AiReviewLeave) => {
    proposalJob.current?.abort();
    setProposalBusy(false);
    setProposalNotice("");
    aiReview.close();
    const head = controller.getSnapshot().head;
    if (leave.kind === "close" || !head) {
      setAiFlow(
        aiFlow && {
          ...aiFlow,
          id: ++aiFlowId.current,
          open: false,
          ended: true,
          leaving: null,
        },
      );
      return;
    }
    const { resumeId, step, received } = leave;
    const id = ++aiFlowId.current;
    setAiFlow({
      id,
      resumeId,
      workspaceId: head.workspaceId,
      generation: head.generation,
      step,
      open: true,
      ended: false,
      picking: resumeId === null,
      leaving: null,
      received,
    });
    if (resumeId && (step === "share" || step === "send"))
      aiReview.open(resumeId, id);
  };
  /** Open the picker, or one resume at a step. An unfinished proposal comes back first. */
  const openAiFlow = (resumeId: string | null, step: AiReviewStep) => {
    if (proposalBusy) return;
    const { loaded, pending, unread } = proposalStatus.current;
    if (aiFlow && !aiFlow.ended) {
      if (resumeId === null) {
        changeAiFlow({ open: true, picking: true });
        return;
      }
      if (aiFlow.resumeId === resumeId && proposalResume) {
        changeAiFlow({
          open: true,
          picking: false,
          step: loaded ? "review" : step,
        });
        return;
      }
      if (pending || unread) {
        changeAiFlow({
          open: true,
          picking: false,
          leaving: { kind: "switch", resumeId, step },
        });
        return;
      }
    }
    leaveAiFlow({ kind: "switch", resumeId, step });
  };
  /** Open suggestions a connected app sent. An unfinished proposal is kept until the customer decides. */
  const openSuggestions = async (review: AgentReviewSummary) => {
    if (!agents || proposalBusy) return;
    const refuse = (description: string) =>
      toast.add({
        type: "error",
        title: "Suggestions could not be opened",
        description,
      });
    const current = aiFlow?.received;
    if (
      aiFlow &&
      !aiFlow.ended &&
      current?.id === review.id &&
      current.number === review.proposal?.number
    ) {
      changeAiFlow({ open: true, picking: false, step: "review" });
      return;
    }
    let stored: AgentSuggestions;
    try {
      stored = await agents.store.suggestions(review.id);
    } catch (error) {
      refuse(errorMessage(error));
      void agents.store.load({ supersede: true }).catch(() => {});
      return;
    }
    const { summary } = stored;
    const head = controller.getSnapshot().head;
    if (
      head?.workspaceId !== summary.workspaceId ||
      head.generation !== summary.generation ||
      !head.document.resumes.some(({ id }) => id === summary.resumeId)
    ) {
      refuse("The reviewed resume or workspace is no longer available.");
      return;
    }
    const proposal = parseReviewProposal(stored.proposal, summary.resumeId);
    const original = parseOriginalReview(stored.review);
    if (typeof proposal === "string" || typeof original === "string") {
      refuse(typeof proposal === "string" ? proposal : String(original));
      return;
    }
    const next: AiReviewLeave = {
      kind: "switch",
      resumeId: summary.resumeId,
      step: "review",
      received: {
        id: summary.id,
        number: summary.proposal!.number,
        keptUntil: summary.proposal!.keptUntil,
        proposal,
        original,
      },
    };
    // Loading takes a moment, so the review open by now decides what happens.
    const { flow, busy } = latestAiFlow.current;
    if (busy) return;
    const { pending, unread } = proposalStatus.current;
    if (flow && !flow.ended && (pending || unread))
      showAiFlow({ ...flow, open: true, picking: false, leaving: next });
    else leaveAiFlow(next);
  };
  /** Open the Career details handoff where the user left it, or for one section only. */
  const openCareerAi = (
    step?: CareerAiFlow["step"],
    proposalId?: string,
    sectionId?: string,
  ) => {
    const { head } = controller.getSnapshot();
    if (!head) return;
    const used = careerProposals.reviews.some(
      ({ proposal }) => proposal.handoffId === careerAi?.handoffId,
    );
    const empty = isCareerEmpty(head.document);
    // Choices made for an older revision could leave out new records.
    const kept = careerAi?.revision === head.revision ? careerAi : null;
    setCareerAiNotice("");
    setCareerAi({
      open: true,
      step:
        step ??
        (careerProposals.remaining ? "review" : empty ? "give" : "share"),
      handoffId:
        careerAi && !used ? careerAi.handoffId : `h-${crypto.randomUUID()}`,
      sharing: sectionId ? true : (kept?.sharing ?? !empty),
      selection: sectionId
        ? sectionShareSelection(head.document, sectionId)
        : (kept?.selection ?? {
            ...defaultShareSelection(head.document),
            ...(empty && { goals: ["add"] }),
          }),
      revision: head.revision,
      proposalId: proposalId ?? careerAi?.proposalId,
    });
  };
  /** Leave the review for an editor; suggestions and choices stay. */
  const leaveCareerAi = (destination: string) => {
    setCareerAi((flow) => flow && { ...flow, open: false });
    navigate(destination);
  };
  /** Turn the selected suggestions into one unsaved Career update. */
  const prepareCareerUpdate = (id: string) => {
    const show = (open: boolean, notice = "") => {
      setCareerAiNotice(notice);
      setCareerAi((flow) => flow && { ...flow, open });
    };
    const targets = controller.navigationTargets();
    // The question about the open form replaces the review until it is answered.
    show(!targets.some((target) => controller.isDirty(target)));
    resolveTargets(
      targets,
      () =>
        void careerProposals.prepare(id).then((result) => {
          if ("error" in result) show(true, result.error);
          else {
            setUpdateError("");
            leaveCareerAi(result.scope);
          }
        }),
      false,
      () => show(true),
    );
  };
  /** Return to the review after the update was canceled. */
  const leaveCareerUpdate = () => {
    navigate("overview");
    if (careerProposals.reviews.length) openCareerAi("review");
  };
  const removeFromCareerUpdate = (part: string) => {
    const result = careerProposals.removeFromUpdate(part);
    setUpdateError(typeof result === "object" ? result.error : "");
    if (result === "empty")
      void controller.cancel("form").then((outcome) => {
        if (outcome.kind === "discarded") leaveCareerUpdate();
      });
  };
  const announceCareerUpdate = () => {
    const left = careerProposals.reviews.reduce(
      (sum, { counts }) => sum + counts.remaining,
      0,
    );
    const id = toast.add({
      type: "success",
      title: "Career details updated",
      description: left
        ? `${left} ${left === 1 ? "suggestion" : "suggestions"} left to review.`
        : undefined,
      ...(left && {
        timeout: 15_000,
        actionProps: {
          children: "Continue reviewing",
          onClick: () => {
            toast.close(id);
            openCareerAi("review");
          },
        },
      }),
    });
  };
  const stageProposal = ({
    editor,
    impact,
    proposal,
    original,
    rows,
    language,
    confirmations,
    approvals,
    onStaged,
  }: ProposalSelection) => {
    if (!aiFlow || proposalBusy) return;
    const flow = aiFlow;
    const job = new AbortController();
    proposalJob.current = job;
    const career = rows[0]?.career;
    const [editorName, editorScope] =
      editor === "career"
        ? [career?.editor ?? "Career details", "career"]
        : {
            wording: ["Wording", "resume-wording"],
            content: ["Content & order", "resume-content"],
            layout: ["Layout", "resume-layout"],
          }[editor];
    const scope =
      editor === "career" ? career!.scope : `${editorScope}/${flow.resumeId}`;
    const finish = (notice: string, paused = false) => {
      if (job.signal.aborted) return;
      setProposalNotice(notice);
      showAiFlow({ ...flow, open: !paused });
      setProposalBusy(false);
    };
    const apply = async () => {
      await controller.refresh();
      if (job.signal.aborted) return;
      const opened = controller.getSnapshot();
      // Rebase an untouched editor after a Save elsewhere; local edits stay in place.
      if (
        opened.head &&
        opened.draft?.scope === scope &&
        draftConflict(opened.head, opened.draft)
      )
        controller.open(scope, "form", true);
      const current = controller.getSnapshot();
      const head = current.head;
      const resume = head?.document.resumes.find(
        ({ id }) => id === flow.resumeId,
      );
      if (
        !head ||
        head.workspaceId !== flow.workspaceId ||
        head.generation !== flow.generation ||
        !resume ||
        resume.id !== proposal.resumeId ||
        resume.language !== language ||
        (proposal.language !== undefined && proposal.language !== language)
      ) {
        finish(
          "The workspace, resume, or language changed. Review a new proposal for the current resume.",
        );
        return;
      }
      if (current.saving || controller.navigationTargets(scope).length) {
        finish("Resolve the open editor before staging these suggestions.");
        return;
      }
      const draft = current.draft;
      const recovery = recoveryForScope(
        current.recovery,
        scope,
        draft?.draftId,
      );
      if (
        recovery ||
        (draft &&
          (draft.workspaceId !== head.workspaceId ||
            draft.operationId ||
            draftConflict(head, draft)))
      ) {
        if (recovery && controller.hasPreviewDraft(draft)) navigate("backups");
        else {
          setResolvedRecoveryScopes((scopes) =>
            scopes.filter((item) => item !== scope),
          );
          navigate(scope);
        }
        finish(
          `Resolve ${editorName} recovery, conflicts, or the pending Save, then return to this proposal.`,
          true,
        );
        return;
      }
      const invalidDraft = () =>
        finish(
          `Review the current ${editorName} draft before staging these suggestions.`,
        );
      let updated: unknown;
      if (editor === "layout" || editor === "career") {
        const edited =
          draft && controller.isDirty() && draft.scope === scope
            ? draft
            : undefined;
        const latest = reviewProposalRows(
          proposal,
          head.document,
          resume,
          undefined,
          undefined,
          { original, open: edited },
        );
        const unchanged = rows.every(
          (row) =>
            row.status === "eligible" && sameScope(row, latest[row.index]),
        );
        if (editor === "layout") {
          const values = edited ? edited.values : resume.layout;
          if (!resumeLayoutSchema.safeParse(values).success) {
            invalidDraft();
            return;
          }
          updated =
            unchanged &&
            buildLayoutPatch(
              values,
              rows,
              head.document,
              resume,
              confirmations,
            );
        } else if (unchanged) {
          const result = reviewCareerImpact(
            head.document,
            rows,
            language,
            edited?.values,
          );
          if (result && "error" in result) {
            finish(`The merged draft cannot be saved. ${result.error}`);
            return;
          }
          if (result && !sameScope(result.impact, impact)) {
            finish(
              "The impact on your resumes changed. Review it and confirm again.",
            );
            return;
          }
          updated = result?.values;
        }
      } else if (editor === "wording") {
        const values = proposalOverrides.safeParse(
          draft ? draft.values : resume.overrides,
        );
        const baseline = proposalOverrides.safeParse(
          draft ? draft.baseline : resume.overrides,
        );
        if (!values.success || !baseline.success) {
          invalidDraft();
          return;
        }
        updated = buildProposalPatch(
          values.data,
          rows,
          reviewProposalRows(
            proposal,
            head.document,
            resume,
            values.data,
            baseline.data,
            { original },
          ),
          confirmations,
        );
      } else {
        const values = draft && resumeContentSchema.safeParse(draft.values);
        const baseline = draft && resumeContentSchema.safeParse(draft.baseline);
        if (values?.success === false || baseline?.success === false) {
          invalidDraft();
          return;
        }
        updated = buildContentPatch(
          rows,
          approvals,
          reviewProposalRows(
            proposal,
            head.document,
            resume,
            undefined,
            undefined,
            { original, draft: values?.data, baseline: baseline?.data },
          ),
          head.document,
          resume,
          values?.data,
        );
      }
      if (!updated) {
        finish(
          "A selected suggestion changed. Review the current values before staging again.",
        );
        return;
      }
      navigate(scope);
      if (controller.getSnapshot().draft?.scope !== scope) {
        finish(
          `${editorName} could not be opened. Review the editor before staging again.`,
        );
        return;
      }
      controller.change(updated);
      const stagedDraft = controller.getSnapshot().draft;
      if (flow.received && stagedDraft) {
        const staged = stagedSuggestions.current;
        staged.set(stagedDraft.draftId, [
          ...(staged.get(stagedDraft.draftId) ?? []),
          flow.received,
        ]);
      }
      onStaged();
      finish("", true);
      const { layout, change, target } = rows[0];
      // Shared wording was reviewed in this resume's language.
      if (career) setLanguage(language);
      if (layout) setPreviewRequest({});
      setIssueFocus({
        fieldId:
          career?.id ??
          change?.id ??
          (layout
            ? layout.sectionId === undefined
              ? layout.key
              : // Everything else about a section is edited with its arrangement.
                layoutKey(
                  layout.key === "pageBreaks" ? "pageBreaks" : "arrangements",
                  layout.sectionId,
                )
            : target!.row.id),
        resumeId: resume.id,
        scope: editorScope,
        focusRow: true,
      });
    };
    setProposalBusy(true);
    setProposalNotice("");
    const targets = controller.navigationTargets(scope);
    const leavingDirty = targets.some((target) => controller.isDirty(target));
    if (leavingDirty) showAiFlow({ ...flow, open: false });
    resolveTargets(
      targets,
      () =>
        void apply().catch(() =>
          finish(
            "Staging could not finish. Review the proposal and try again.",
          ),
        ),
      true,
      () => finish("", leavingDirty),
      editorName,
    );
  };
  const recoveryIssue = (target: CareerDraftTarget) => {
    const order = target === "order";
    const draft = order ? state.orderDraft : state.draft;
    const failed = (
      order ? state.orderRecoveryStatus : state.recoveryStatus
    ).startsWith("Recovery failed");
    const reconcile =
      uncertainSave &&
      draft?.operationId &&
      !(order ? orderConflict : formConflict);
    return draft && (failed || reconcile) ? (
      <Alert>
        <AlertTitle>
          {reconcile
            ? "Save outcome unknown"
            : "Edits could not be stored on this device"}
        </AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          {reconcile && (
            <>
              <p>
                Update the draft to the current saved content, review it, then
                Save.
              </p>
              <Button
                variant="outline"
                size="sm"
                disabled={state.saving}
                onClick={() => controller.reconcile(target)}
              >
                Update to current
              </Button>
            </>
          )}
          {failed && (
            <>
              <p>
                Keep this tab open or export your edits to recover them later.
              </p>
              <Button variant="outline" size="sm" onClick={exportRecovery}>
                Export recovery
              </Button>
            </>
          )}
        </AlertDescription>
      </Alert>
    ) : null;
  };
  const formReviewOpen = Boolean(storedDraft && reviewTarget === "form");
  const listedRecovery = state.recovery.filter(
    (draft) =>
      draft.draftId !== state.draft?.draftId &&
      draft.draftId !== state.orderDraft?.draftId,
  );
  const undoReplacementButton = (
    <Button
      size="sm"
      variant="outline"
      className="justify-self-start"
      disabled={state.saving || !canReplaceWorkspace}
      onClick={() =>
        requestWorkspaceReview({
          kind: "restore",
          generation: state.head?.generation,
        })
      }
    >
      Undo replacement
    </Button>
  );
  const draftImportBusy = draftImports.some(({ status }) =>
    ["waiting", "reading", "saving"].includes(status),
  );
  const workspaceImportCard = workspaceImport &&
    (workspaceImport.error || importPending === "workspace") && (
      <FileCard
        file={workspaceImport.file}
        inputId="workspace-import-file"
        state={workspaceImport.error ? "error" : "processing"}
        status={
          workspaceImport.error
            ? "Not imported"
            : "Validating import… Your saved workspace is unchanged."
        }
        error={workspaceImport.error}
        onCancel={workspaceImport.error ? undefined : cancelWorkspaceImport}
        onRetry={
          workspaceImport.error
            ? () => void importFile(workspaceImport.file, "workspace")
            : undefined
        }
        onDismiss={
          workspaceImport.error ? () => setWorkspaceImport(null) : undefined
        }
      />
    );
  const dataSectionFeedback = (section: DataActionSection) => {
    const error = [
      section === "workspace" ? state.error : "",
      section === "workspace" ? localError : "",
      section === "drafts" ? state.orderError : "",
      dataError?.section === section ? dataError.message : "",
    ]
      .filter(Boolean)
      .join("\n");
    return (
      <>
        {section === "workspace" && workspaceImportCard
          ? workspaceImportCard
          : importPending === section && (
              <p role="status" className="text-sm text-muted-foreground">
                Validating import… Your saved workspace is unchanged.
              </p>
            )}
        {section === "workspace" && backupPending && (
          <p role="status" className="text-sm text-muted-foreground">
            Preparing backup with private versions…
          </p>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>Action needs attention</AlertTitle>
            <AlertDescription className="wrap-anywhere whitespace-pre-wrap">
              {error}
            </AlertDescription>
          </Alert>
        )}
      </>
    );
  };
  const dataPanel = (
    <div className="flex flex-col gap-4">
      <SettingsSection
        title="Workspace"
        description="Saved career details, resumes, and workspace settings live here."
      >
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          {accountMode ? (
            <p>
              Saved content is stored in your account. Drafts and unconfirmed
              Saves stay in this browser. Clearing browser storage or eviction
              can remove them.
            </p>
          ) : state.storageMode === "durable" ? (
            <p>
              Saved content is stored in this browser. Clearing browser storage
              or eviction can remove local data.
            </p>
          ) : null}
          <p role="status">{state.status}</p>
        </div>
        <WorkspaceBackups
          exportWorkspace={() => {
            setDataError(null);
            try {
              exportWorkspace();
            } catch (error) {
              setDataError({
                section: "workspace",
                message: errorMessage(error),
              });
            }
          }}
          exportBackup={() => void exportBackup()}
          pending={backupPending}
          unavailableReason={
            state.storageMode === "session"
              ? "Private versions can't be included while Saves stay in this tab. Return to durable saving to include them."
              : state.durable
                ? undefined
                : "Private versions can't be included because saving is unavailable."
          }
          importControl={
            <Field>
              <FieldLabel htmlFor="workspace-import-file">
                Import backup
              </FieldLabel>
              <FileDropzone
                id="workspace-import-file"
                accept={JSON_FILES}
                maxBytes={VERSION_BACKUP_BYTES}
                invalid={Boolean(workspaceImport?.error)}
                hint={`JSON · Up to ${mib(VERSION_BACKUP_BYTES)} with private versions, ${mib(WORKSPACE_BYTES)} workspace only`}
                onSelect={([file]) => void importFile(file, "workspace")}
              />
            </Field>
          }
          feedback={dataSectionFeedback("workspace")}
        />
        {previousAvailable && (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-muted-foreground">
              {PREVIOUS_WORKSPACE_EXPLANATION}
            </p>
            {undoReplacementButton}
          </div>
        )}
        {previousAvailability?.error && (
          <Alert variant="destructive">
            <AlertTitle>Could not check for a previous workspace</AlertTitle>
            <AlertDescription>{previousAvailability.error}</AlertDescription>
            <Button
              size="sm"
              variant="outline"
              className="justify-self-start"
              onClick={() => setPreviousRetry((retry) => retry + 1)}
            >
              Retry previous workspace check
            </Button>
          </Alert>
        )}
      </SettingsSection>
      <Separator />
      <Collapsible open={draftRecoveryOpen} onOpenChange={setDraftRecoveryOpen}>
        <h3>
          <CollapsibleTrigger
            render={<Button size="sm" variant="ghost" />}
            className={disclosureTriggerClassName}
          >
            <DisclosureChevron />
            <DisclosureLabel>Draft recovery</DisclosureLabel>
          </CollapsibleTrigger>
        </h3>
        <CollapsibleContent>
          <DisclosureGuide>
            <SettingsSection
              title="Unsaved drafts"
              description="Recover edits after a reload, crash, or closed tab. Import drafts from another browser to continue editing them here."
            >
              <RecoveryList
                drafts={listedRecovery}
                disabled={state.saving}
                label={recoveryLabel}
                document={documentValue}
                language={contentLanguage}
                outdated={(draft) =>
                  Boolean(state.head && draftConflict(state.head, draft))
                }
                onRestore={restoreRecovery}
                onDiscard={(draft) => controller.discardRecovery(draft)}
                onExport={exportRecovery}
              />
              {!canExportDrafts && (
                <p className="text-sm text-muted-foreground">
                  No unsaved drafts on this device
                </p>
              )}
              <Field>
                <FieldLabel htmlFor="recovery-import-file">
                  Import unsaved drafts
                </FieldLabel>
                <FileDropzone
                  id="recovery-import-file"
                  size="sm"
                  multiple
                  accept={JSON_FILES}
                  maxBytes={RECOVERY_BYTES}
                  invalid={draftImports.some(({ error }) => error)}
                  hint={`JSON · Up to ${mib(RECOVERY_BYTES)} per file`}
                  onSelect={(files) => void importDrafts(files)}
                />
              </Field>
              {draftImports.length > 0 && (
                <ul
                  aria-label="Draft files"
                  className="flex min-w-0 flex-col gap-2"
                >
                  {draftImports.map((item) => {
                    const { id, file, job, status, error } = item;
                    const pending =
                      status === "waiting" || status === "reading";
                    return (
                      <li key={id}>
                        <FileCard
                          file={file}
                          inputId="recovery-import-file"
                          state={
                            error
                              ? "error"
                              : status === "done"
                                ? "done"
                                : status === "reading" || status === "saving"
                                  ? "processing"
                                  : "idle"
                          }
                          status={
                            error && !item.retryable
                              ? "Import incomplete"
                              : DRAFT_IMPORT_STATUS[status]
                          }
                          error={error}
                          onCancel={
                            pending
                              ? () => {
                                  job.abort();
                                  removeDraftImport(id);
                                }
                              : undefined
                          }
                          onRetry={
                            item.retryable && !draftImportBusy
                              ? () => void importDrafts([file], id)
                              : undefined
                          }
                          onDismiss={
                            pending || status === "saving"
                              ? undefined
                              : () => removeDraftImport(id)
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="flex flex-wrap gap-2 empty:hidden">
                {canExportDrafts && (
                  <Button size="sm" variant="outline" onClick={exportRecovery}>
                    <Download data-icon="inline-start" aria-hidden="true" />
                    Export unsaved drafts
                  </Button>
                )}
                {panel === "data" && (state.draft || state.orderDraft) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      navigate(
                        settingsDraft
                          ? `settings/${state.draft?.scope}`
                          : view.background,
                      )
                    }
                  >
                    Back to editing
                  </Button>
                )}
              </div>
              {dataSectionFeedback("drafts")}
              {rawExport && canExportDrafts && (
                <Button
                  size="sm"
                  variant="outline"
                  className="self-start"
                  onClick={() => downloadRecovery(true)}
                >
                  Export raw recovery chunks
                </Button>
              )}
            </SettingsSection>
          </DisclosureGuide>
        </CollapsibleContent>
      </Collapsible>
      <Separator />
      <SettingsSection
        title="Sample workspace"
        description="Open a review of fictional career details and resumes."
      >
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          disabled={loadingSample || state.saving || !canReplaceWorkspace}
          onClick={() => void loadSample()}
        >
          {loadingSample ? "Loading sample…" : "Load sample workspace"}
        </Button>
        {dataSectionFeedback("sample")}
      </SettingsSection>
      <Separator />
      <DeleteWorkspaceData
        owner={accountMode ? "account" : "guest"}
        head={state.head}
        available={canReplaceWorkspace}
        busy={state.saving}
        unsaved={
          listedRecovery.length +
          (["form", "order"] as const).filter((target) =>
            controller.isDirty(target),
          ).length
        }
        previousAvailable={previousAvailable}
        publicLinks={
          releases?.state.list
            ? {
                shares: releases.state.list.shares.length,
                links: releases.state.list.links.length,
                releases: releases.state.list.links.reduce(
                  (sum, link) => sum + link.releases.length,
                  0,
                ),
              }
            : undefined
        }
        deletion={state.workspaceDeletion}
        exportWorkspace={(head) =>
          head.document && exportWorkspace(head as CareerHead)
        }
        refreshRecovery={async () => {
          await controller.reloadRecovery();
        }}
        onDelete={(reviewed) => controller.deleteWorkspaceData(reviewed)}
        onResolve={(id) => controller.resolveWorkspaceDeletion(id)}
        onRetry={(id) => controller.retryWorkspaceDeletion(id)}
        onCancelAttempt={(id) => controller.cancelWorkspaceDeletion(id)}
        onDeleted={(result) =>
          toast.add({
            type: "success",
            title:
              result.by === "another-request"
                ? "Workspace data was already deleted"
                : "Workspace data deleted",
            description:
              result.cleanup === "pending"
                ? "You're starting fresh. This browser's local copy still needs clearing in Settings › Data."
                : "You're starting fresh.",
          })
        }
      />
    </div>
  );
  // These destinations show a list or overview even while a draft is open.
  const formShown =
    Boolean(state.draft) &&
    !settingsDraft &&
    !missingDestination &&
    !comparing &&
    !["library", "presets", "resumes", "backups"].includes(destination) &&
    !/^resume-(?:overview|versions)\//.test(destination);
  const orderShown =
    listSection && (!listSection.archived || controller.isDirty("order"));
  // Form and order errors appear beside their own Save when it is on screen.
  const workspaceError = [
    formShown || (panel && settingsDraft) ? "" : state.error,
    orderShown ? "" : state.orderError,
    localError,
  ]
    .filter(Boolean)
    .join("\n");
  const settingsForm =
    state.draft && settingsDraft ? (
      // Fills the panel so the actions rest at its bottom when the form is short.
      <div className="flex flex-1 flex-col gap-4">
        {recoveryIssue("form")}
        <fieldset
          disabled={state.saving || formReviewOpen}
          className="flex flex-col gap-4"
        >
          {state.draft.scope === "defaults" ? (
            <LayoutFields
              values={state.draft.values}
              defaults={appLayoutDefaults}
              onChange={(values) => controller.change(values)}
            />
          ) : (
            <DraftEditor
              document={documentValue}
              scope="languages"
              values={state.draft.values}
              language={contentLanguage}
              onChange={(values) => controller.change(values)}
            />
          )}
        </fieldset>
        {formConflict && !formReviewOpen ? (
          <ConflictPanel
            conflict={formConflict}
            disabled={state.saving}
            onKeepDraft={() => controller.reconcile()}
            onUseSaved={() => {
              const savedScope = state.draft!.scope;
              return controller.cancel().then((outcome) => {
                if (outcome.kind === "discarded") controller.open(savedScope);
              });
            }}
            onExport={exportRecovery}
          />
        ) : null}
        <FormActions
          sticky
          error={state.error}
          status={
            controller.isDirty() ? state.recoveryStatus : "No unsaved changes"
          }
          className="-mx-(--scroll-inset) mt-auto -mb-(--scroll-inset) px-(--scroll-inset) [--card-spacing:--spacing(4)]"
        >
          <Button
            variant="outline"
            disabled={
              (!controller.isDirty() && !restoredDraft) ||
              state.saving ||
              formReviewOpen
            }
            onClick={() => {
              const savedScope = state.draft!.scope;
              void controller.cancel().then((outcome) => {
                if (outcome.kind === "discarded") controller.open(savedScope);
              });
            }}
          >
            Cancel
          </Button>
          <Button
            disabled={!controller.isDirty() || state.saving || formReviewOpen}
            onClick={() => {
              const savedScope = state.draft!.scope;
              void controller.save().then((saved) => {
                if (saved) controller.open(savedScope);
              });
            }}
          >
            Save
          </Button>
        </FormActions>
      </div>
    ) : null;
  return (
    <div
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          ["z", "y"].includes(event.key.toLowerCase())
        ) {
          if (
            event.target instanceof HTMLElement &&
            (event.target.isContentEditable ||
              /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))
          )
            return;
          if (controller.hasUnsavedChanges()) {
            event.stopPropagation();
            return;
          }
          event.preventDefault();
          workspaceHistory(
            event.key.toLowerCase() === "y" || event.shiftKey ? "redo" : "undo",
          );
        }
      }}
    >
      <SettingsDialog
        panel={panel}
        historyKey={view.index}
        navigate={navigate}
        close={closeSettings}
        returnFocus={settingsReturnFocus}
      >
        {panel === "data" ? (
          dataPanel
        ) : ["languages", "defaults"].includes(panel ?? "") ? (
          settingsForm
        ) : panel === "account" ? (
          <AccountPanel
            session={account?.session}
            store={account?.store}
            actions={accountActions}
            unconfirmed={unconfirmedAccountWork}
            exportWorkspace={() => exportWorkspace()}
          >
            {account?.session.kind === "authenticated" && (
              <GuestImport
                disabled={state.saving || !canReplaceWorkspace}
                review={() => requestWorkspaceReview({ kind: "import" })}
                error={localError}
              />
            )}
          </AccountPanel>
        ) : panel === "ai" ? (
          <AiPanel
            session={account?.session}
            agents={agents}
            releases={releases}
            onSuggestions={(review) =>
              leaveSettings(() => void openSuggestions(review))
            }
            onCareerSuggestions={(proposal) =>
              leaveSettings(
                () =>
                  void receivedCareer.open(proposal).then((id) => {
                    if (id) openCareerAi("review", id);
                  }),
              )
            }
          />
        ) : panel === "releases" ? (
          <ReleasesPanel
            releases={releases}
            session={account?.session}
            resumes={documentValue?.resumes ?? []}
          />
        ) : null}
        {panel ? recoveryDialog : null}
      </SettingsDialog>
      {!panel ? recoveryDialog : null}
      <SignOutConfirmation
        actions={accountActions}
        unconfirmed={unconfirmedAccountWork}
        exportRecovery={exportRecovery}
      />
      <AiReviewDialog
        flow={aiFlow}
        statusRef={proposalStatus}
        onFlow={changeAiFlow}
        onLeave={leaveAiFlow}
        onClosed={() => setAiFlow((flow) => (flow?.ended ? null : flow))}
        review={aiReview}
        releases={accountMode ? releases : null}
        agents={accountMode ? agents : null}
        onSuggestions={(review) => void openSuggestions(review)}
        onSignIn={
          account?.session.kind === "guest"
            ? () => openAuthPage("sign-in")
            : undefined
        }
        onIssue={(target) => {
          changeAiFlow({ open: false });
          openOutputIssue(target);
        }}
        onCreateResume={() => {
          leaveAiFlow({ kind: "close" });
          addResume();
        }}
        busy={proposalBusy}
        notice={proposalNotice}
        onStage={stageProposal}
        controller={controller}
        preview={preview.coordinator}
        document={documentValue}
        resume={proposalResume}
        currentResumeId={activeResume?.id}
        draft={proposalOverrides.safeParse(proposalDraft?.values).data}
        baseline={proposalOverrides.safeParse(proposalDraft?.baseline).data}
        openDraft={state.draft}
        revision={state.head!.revision}
      />
      <CareerAiDialog
        key={`${state.head!.workspaceId}/${state.head!.generation}`}
        flow={careerAi}
        onFlow={(change) =>
          setCareerAi((flow) => flow && { ...flow, ...change })
        }
        head={state.head!}
        language={contentLanguage}
        proposals={careerProposals}
        notice={careerAiNotice}
        onPrepare={prepareCareerUpdate}
        onOpenUpdate={(id) => {
          const scope = careerProposals.updateScope(id);
          if (scope) leaveCareerAi(scope);
        }}
        onOpen={leaveCareerAi}
        received={receivedCareer}
        connected={
          accountMode && agents && careerAi
            ? (details) => (
                <CareerSendPanel
                  agents={agents}
                  head={state.head!}
                  handoffId={careerAi.handoffId}
                  selection={careerAi.selection}
                  details={details}
                  onChanged={() => void controller.refresh()}
                />
              )
            : undefined
        }
        onDownload={(content, filename) =>
          download(
            new Blob([content], {
              type: filename.endsWith(".md")
                ? "text/markdown;charset=utf-8"
                : "application/json;charset=utf-8",
            }),
            filename,
          )
        }
      />

      <ResumeManager
        document={documentValue}
        saving={state.saving}
        reviewWithAi={(id) => openAiFlow(id, "share")}
        importReviewProposals={(id) => openAiFlow(id, "add")}
        useLayoutForBlankResumes={(resume) => reviewLayoutAsDefaults(resume.id)}
        getDocument={() => controller.getSnapshot().head!.document}
        getResume={(id) =>
          controller
            .getSnapshot()
            .head?.document.resumes.find((resume) => resume.id === id)
        }
        navigate={navigate}
        createRequested={addingResume}
        onCreateHandled={() => setAddingResume(false)}
        guard={(action) =>
          resolveTargets(controller.navigationTargets(), action)
        }
        deleteResume={(id) => void controller.reviewResumeDeletion(id)}
        commit={async (scope, values, after) => {
          // Collection navigation already resolved mounted drafts. Each command opens a recoverable immutable Save scope.
          if (
            controller
              .navigationTargets()
              .some((target) => controller.isDirty(target))
          )
            return false;
          for (const target of controller.navigationTargets())
            if ((await controller.cancel(target)).kind !== "discarded")
              return false;
          const saved = await controller.command(scope, values);
          if (saved) navigate(after);
          else {
            setLocalError(controller.getSnapshot().error);
            navigate(scope);
          }
          return saved;
        }}
      >
        {(resumeActions) => (
          <CareerWorkspaceShell
            document={documentValue}
            accountMenu={(side) => (
              <AccountMenu
                session={account?.session}
                actions={accountActions}
                navigate={navigate}
                side={side}
              />
            )}
            aiMenu={(side, onChoose) => (
              <AiMenu
                side={side}
                suggestions={
                  accountMode ? readySuggestions(agents?.state.connections) : []
                }
                onReview={() => {
                  onChoose?.();
                  openAiFlow(null, "share");
                }}
                careerSuggestions={careerProposals.remaining}
                onCareer={() => {
                  onChoose?.();
                  openCareerAi();
                }}
                onSuggestions={(review) => {
                  onChoose?.();
                  void openSuggestions(review);
                }}
                onSettings={() => {
                  onChoose?.();
                  navigate("settings/ai");
                }}
              />
            )}
            closeSettings={closeSettings}
            resumeActions={resumeActions}
            careerActions={careerActions}
            destination={destination}
            editorRequest={issueFocus ?? libraryEditorRequest}
            previewRequest={previewRequest}
            libraryItemState={
              state.draft?.values && typeof state.draft.values === "object"
                ? "new"
                : "missing"
            }
            navigate={navigate}
            addSection={careerActions.addSection}
            addResume={addResume}
            language={contentLanguage}
            setLanguage={setLanguage}
            status={state.status}
            history={{
              canUndo: Boolean(state.undoCount) && !state.saving,
              canRedo: Boolean(state.redoCount) && !state.saving,
              undo: () => workspaceHistory("undo"),
              redo: () => workspaceHistory("redo"),
            }}
            onMobilePreview={preview.commands.mobile}
            output={(visible) =>
              state.head && previewResume ? (
                <LiveOutput
                  preview={preview}
                  head={state.head}
                  resume={previewResume}
                  visible={visible}
                  showSelector={!activeResume}
                  onIssue={openOutputIssue}
                  reading={reading}
                  livePreview={{
                    enabled: state.preferences.livePreview,
                    editor: keepPreviewCurrent,
                    change: (livePreview) =>
                      void controller.changePreferences({ livePreview }),
                    status: state.preferenceStatus,
                    retry: () => void controller.changePreferences(),
                  }}
                />
              ) : null
            }
          >
            {state.recoveryCleanupPending && (
              <Alert>
                <AlertTitle>Recovery cleanup pending</AlertTitle>
                <AlertDescription>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void controller.retryRecoveryCleanup()}
                  >
                    Retry recovery cleanup
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 basis-48">
                <div className="flex items-center gap-2 [&>svg]:size-8 [&>svg]:shrink-0">
                  {activeResume ? (
                    <FileText
                      aria-hidden="true"
                      className="resume-color text-(--resume-color)"
                      data-resume-color={activeResume.color ?? "indigo"}
                    />
                  ) : libraryKind === "preset" ? (
                    <Palette aria-hidden="true" />
                  ) : iconKind ? (
                    <CareerSectionIcon
                      kind={iconKind}
                      icon={contextSection?.icon}
                    />
                  ) : null}
                  <h1 tabIndex={-1} data-workspace-heading>
                    {title}
                  </h1>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {activeResume
                    ? `This resume · ${contentLanguage}`
                    : versionResume
                      ? `${versionResume.name || "Untitled resume"} · Private versions`
                      : destination === "resumes" || comparingResumes
                        ? "Resumes · Independent content and wording"
                        : libraryDestination
                          ? "Library - Reusable configurations"
                          : destination === "backups"
                            ? "Workspace"
                            : "Career details · Shared content"}
                </p>
              </div>
              {destination === "resumes" && (
                <div className="ms-auto flex max-w-full flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    disabled={compareResumes.disabled}
                    onClick={() => navigate("resume-compare")}
                  >
                    <Columns2 data-icon="inline-start" />
                    {compareResumes.label}
                  </Button>
                  <Button disabled={createResume.disabled} onClick={addResume}>
                    <Plus data-icon="inline-start" />
                    {createResume.label}
                  </Button>
                </div>
              )}
              {activeResume && (
                <ResumeActionsMenu
                  document={documentValue}
                  resume={activeResume}
                  actions={resumeActions}
                  editing={destination === `resume-details/${activeResume.id}`}
                />
              )}
              {aiFlow && !aiFlow.open && !aiFlow.ended && !proposalBusy && (
                <Button
                  variant="outline"
                  onClick={() => changeAiFlow({ open: true })}
                >
                  Return to AI review
                </Button>
              )}
              {destination === "presets" && (
                <Button
                  disabled={state.saving || documentValue.presets.length >= 100}
                  onClick={() => careerActions.createLibraryItem()}
                >
                  <Plus data-icon="inline-start" />
                  Create preset
                </Button>
              )}
              {destination === "overview" && !state.draft && (
                <Button
                  disabled={documentValue.sections.length >= 100}
                  onClick={() => setAddingSection(true)}
                >
                  <Plus data-icon="inline-start" />
                  Add section
                </Button>
              )}
              {(contextSection ||
                (destination === "overview" && !state.draft)) && (
                <QuickActionsMenu
                  actions={
                    contextSection
                      ? sectionQuickActions(
                          contextSection,
                          careerActions,
                          navigate,
                          { openLabel: "Edit entries" },
                        ).filter(
                          // Omit the action for the page already open.
                          (action) =>
                            !(
                              (action.key === "open" &&
                                destination === `list/${contextSection.id}`) ||
                              (action.key === "properties" &&
                                destination === `section/${contextSection.id}`)
                            ),
                        )
                      : careerDetailsQuickActions(
                          documentValue,
                          careerActions,
                          navigate,
                        ).filter(({ key }) => key === "order" || key === "ai")
                  }
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={
                        contextSection ? "Section actions" : "Overview actions"
                      }
                    />
                  }
                />
              )}
              {openEntry && entrySection && (
                <QuickActionsMenu
                  actions={entryQuickActions(entrySection, openEntry, {
                    duplicate: () =>
                      duplicateCareerEntry(entrySection, openEntry),
                    archive: () =>
                      toggleRecordArchive({ kind: "entry", id: openEntry.id }),
                    remove: () =>
                      startRecordDelete({ kind: "entry", id: openEntry.id }),
                    busy: state.saving,
                  })}
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Entry actions"
                    />
                  }
                />
              )}
            </div>
            {careerDetailsChild && !missingDestination && (
              <Button
                variant="ghost"
                className="self-start"
                onClick={() => navigate("overview")}
              >
                <ArrowLeft data-icon="inline-start" />
                Back to Career details
              </Button>
            )}
            {rawExport && canExportDrafts && (
              <Button variant="outline" onClick={() => downloadRecovery(true)}>
                Export raw recovery chunks
              </Button>
            )}
            {(state.storageMode === "session" || state.sessionCommits > 0) && (
              <Alert>
                <AlertTitle>Saving in this tab only</AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-2">
                  <span>
                    {state.sessionCommits === 1
                      ? "1 Save exists"
                      : `${state.sessionCommits} Saves exist`}{" "}
                    only in this tab. Browser storage is unchanged; closing this
                    tab loses them unless you export or keep them.
                  </span>
                  {state.storageMode === "unavailable" ? (
                    <span>
                      Browser storage could not be opened. Export this
                      tab&apos;s saved workspace from Settings › Data before
                      closing.
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={state.saving}
                      onClick={() => {
                        if (state.draft || state.orderDraft) {
                          setLocalError(
                            "Resolve pending forms with Cancel, Discard, or Save before returning to durable saving.",
                          );
                          return;
                        }
                        setLocalError("");
                        void Promise.all([
                          controller.durableHead(),
                          controller.previous(),
                        ])
                          .then(([head, previous]) => {
                            setSessionExportChoice(false);
                            setSessionReviewError("");
                            setSessionReview(head ? { head, previous } : null);
                          })
                          .catch((error) => setLocalError(errorMessage(error)));
                      }}
                    >
                      Return to durable saving
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}
            <Dialog
              open={Boolean(sessionReview)}
              onOpenChange={(open) => {
                if (!open) setSessionReview(null);
              }}
            >
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Return to durable saving</DialogTitle>
                  <DialogDescription>
                    Choose which saved workspace continues. The browser&apos;s
                    durable workspace is at revision{" "}
                    {sessionReview?.head.revision} (generation{" "}
                    {sessionReview?.head.generation}). This tab has{" "}
                    {state.sessionCommits} tab-only{" "}
                    {state.sessionCommits === 1 ? "Save" : "Saves"}. Replacing
                    keeps the durable workspace as the one previous workspace.
                    Unresolved recovery is kept either way.
                    {sessionReview?.previous
                      ? ` Keeping this tab replaces the retained snapshot at revision ${sessionReview.previous.revision} (generation ${sessionReview.previous.generation}).`
                      : " No previous snapshot is currently retained."}
                  </DialogDescription>
                </DialogHeader>
                {sessionReviewError && (
                  <Alert variant="destructive">
                    <AlertTitle>Action needs attention</AlertTitle>
                    <AlertDescription>{sessionReviewError}</AlertDescription>
                  </Alert>
                )}
                {sessionReview?.previous && !sessionExportChoice && (
                  <Button
                    variant="outline"
                    className="h-auto whitespace-normal"
                    onClick={() => {
                      try {
                        exportWorkspace(sessionReview.previous);
                        setSessionExportChoice(true);
                        setSessionReviewError("");
                      } catch (error) {
                        setSessionReviewError(
                          `Export failed. Retry or explicitly continue without export. ${errorMessage(error)}`,
                        );
                      }
                    }}
                  >
                    Export snapshot being replaced (download initiated)
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={() => {
                    setSessionExportChoice(true);
                    setSessionReviewError("");
                  }}
                >
                  Continue without exporting snapshot
                </Button>
                <DialogFooter className="flex-wrap">
                  <Button
                    variant="outline"
                    onClick={() => setSessionReview(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      try {
                        exportWorkspace();
                      } catch (error) {
                        setSessionReviewError(errorMessage(error));
                      }
                    }}
                  >
                    Export this tab&apos;s workspace
                  </Button>
                  <Button
                    variant="outline"
                    disabled={state.saving}
                    onClick={() => {
                      if (!sessionReview) return;
                      void controller
                        .leaveSessionMode("keep-durable", sessionReview.head)
                        .then((done) => {
                          if (done) setSessionReview(null);
                          else
                            setSessionReviewError(
                              controller.getSnapshot().error,
                            );
                        });
                    }}
                  >
                    Discard tab-only Saves
                  </Button>
                  <Button
                    disabled={state.saving || !sessionExportChoice}
                    onClick={() => {
                      if (!sessionReview) return;
                      void controller
                        .leaveSessionMode("replace-durable", sessionReview.head)
                        .then((done) => {
                          if (done) {
                            announceReplacement(
                              sessionReview.head.workspaceId,
                              sessionReview.head.generation + 1,
                              false,
                              false,
                            );
                            setSessionReview(null);
                          } else
                            setSessionReviewError(
                              controller.getSnapshot().error,
                            );
                        });
                    }}
                  >
                    Keep this tab&apos;s workspace
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            {state.historyBoundary && (
              <p>
                Oldest history steps are unavailable (100 steps / 32 MiB). Undo
                is not a backup.
              </p>
            )}
            {workspaceError && (
              <Alert variant="destructive">
                <AlertTitle>Action needs attention</AlertTitle>
                <AlertDescription className="whitespace-pre-wrap">
                  {workspaceError}
                </AlertDescription>
              </Alert>
            )}
            {listSection && recoveryIssue("order")}
            {listSection &&
              orderConflict &&
              orderConflict.scope === `entries/${listSection.id}` && (
                <ConflictPanel
                  conflict={orderConflict}
                  subject="entry order"
                  disabled={state.saving}
                  comparison={
                    <div className="grid gap-4 sm:grid-cols-2">
                      {(
                        [
                          ["Current saved order", orderConflict.saved],
                          ["Your entry order", orderConflict.draft],
                        ] as const
                      ).map(([title, ids]) => (
                        <section key={title} aria-label={title}>
                          <h3 className="text-sm font-medium">{title}</h3>
                          <ol className="list-decimal ps-5 text-sm">
                            {(Array.isArray(ids) ? ids : []).map((id) => {
                              const entry = listSection.entries.find(
                                (item) => item.id === id,
                              );
                              return (
                                <li key={String(id)}>
                                  {entry
                                    ? careerEntryLabel(entry, contentLanguage)
                                    : "Missing entry"}
                                </li>
                              );
                            })}
                          </ol>
                        </section>
                      ))}
                    </div>
                  }
                  onKeepDraft={() => controller.reconcile("order")}
                  onUseSaved={() => void controller.cancel("order")}
                  onExport={exportRecovery}
                />
              )}
            {listSection && (
              <CareerEntryList
                key={listSection.id}
                section={listSection}
                language={contentLanguage}
                selectedId={scope.startsWith("entry/") ? scopeId : undefined}
                visit={view.index}
                ids={
                  validOrderDraft
                    ? (validOrderDraft.values as string[])
                    : listSection.entries.map((entry) => entry.id)
                }
                revision={entryListRevision}
                dirty={Boolean(orderDraft) && controller.isDirty("order")}
                saving={
                  state.saving ||
                  Boolean(storedDraft && reviewTarget === "order")
                }
                showFooter={true}
                recoveryStatus={state.orderRecoveryStatus}
                error={state.orderError}
                onBeforeReorder={beforeEntryReorder}
                onReorder={(ids) => {
                  controller.open(`entries/${listSection.id}`, "order");
                  controller.change(ids, "order");
                  if (
                    !controller.getSnapshot().draft &&
                    destination === `list/${listSection.id}`
                  )
                    navigate(`entries/${listSection.id}`);
                }}
                onSave={() => void controller.save(false, "order")}
                onCancel={() => void controller.cancel("order")}
                onOpen={(entry) => navigate(`entry/${entry.id}`)}
                onCreate={() =>
                  careerActions.createEntry(listSection.id, navigate)
                }
                onDuplicate={(entry) =>
                  duplicateCareerEntry(listSection, entry)
                }
                onArchive={(entry) =>
                  toggleRecordArchive({ kind: "entry", id: entry.id })
                }
                onDelete={(entry) =>
                  startRecordDelete({ kind: "entry", id: entry.id })
                }
                onRestoreSection={() =>
                  toggleRecordArchive({ kind: "section", id: listSection.id })
                }
              />
            )}
            <ResumeViewTabs
              resume={activeResume}
              destination={destination}
              saving={state.saving}
              navigate={navigate}
            >
              {destination === "library" ? (
                <LibraryOverview navigate={navigate} />
              ) : destination === "presets" ? (
                <SetupLibrary
                  document={documentValue}
                  navigate={navigate}
                  disabled={state.saving}
                  commit={libraryCommand}
                  createResume={resumeActions.create}
                  onUsePreset={loadLibraryPreset}
                />
              ) : destination === "resumes" ? (
                <CareerResumeCollection
                  document={documentValue}
                  navigate={navigate}
                  actions={resumeActions}
                />
              ) : destination.startsWith("resume-overview/") && activeResume ? (
                <ResumeOverview
                  document={documentValue}
                  resume={activeResume}
                  versions={
                    <VersionSummary
                      controller={controller}
                      state={state}
                      resumeId={activeResume.id}
                    />
                  }
                />
              ) : destination.startsWith("resume-versions/") && activeResume ? (
                <ResumeVersions
                  key={activeResume.id}
                  controller={controller}
                  state={state}
                  resume={activeResume}
                  preview={preview.coordinator}
                  guard={(action) =>
                    resolveTargets(controller.navigationTargets(), action)
                  }
                  compare={({ resumeId, versionId }, current) =>
                    navigate(
                      `version-compare/${resumeId}/${versionId}${current ? "/current" : ""}`,
                    )
                  }
                  releases={accountMode ? releases : null}
                />
              ) : versionRoute && versionResume ? (
                <VersionComparison
                  key={JSON.stringify([
                    destination,
                    state.head?.workspaceId,
                    state.head?.generation,
                  ])}
                  controller={controller}
                  state={state}
                  resume={versionResume}
                  versionId={versionRoute.versionId}
                  withCurrent={versionRoute.current}
                  coordinator={preview.coordinator}
                  onIssue={openOutputIssue}
                  back={() => navigate(`resume-versions/${versionResume.id}`)}
                />
              ) : comparingResumes ? (
                state.head && (
                  <ResumeComparison
                    key={JSON.stringify([
                      destination,
                      comparisonVisit,
                      state.head.workspaceId,
                      state.head.generation,
                    ])}
                    head={state.head}
                    initialLeftId={destination.split("/")[1]}
                    coordinator={preview.coordinator}
                    onIssue={openOutputIssue}
                  />
                )
              ) : missingDestination ? (
                <Card>
                  <CardHeader>
                    <CardTitle>Record unavailable</CardTitle>
                    <CardDescription>
                      This record is missing or was never saved. Any recoverable
                      draft remains in Settings › Data.
                    </CardDescription>
                  </CardHeader>
                  <CardFooter className="justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={() => navigate("overview")}
                    >
                      Career details
                    </Button>
                    <Button
                      onClick={() => {
                        setDraftRecoveryOpen(true);
                        navigate("backups");
                      }}
                    >
                      Draft recovery
                    </Button>
                  </CardFooter>
                </Card>
              ) : state.draft &&
                activeResume &&
                scope.startsWith("resume-details/") &&
                resumeDetailsDraftSchema.safeParse(state.draft.values)
                  .success ? (
                <Card>
                  <CardHeader variant="bar">
                    <CardTitle
                      size="section"
                      tabIndex={-1}
                      data-editing-form-heading
                    >
                      Edit properties
                    </CardTitle>
                    <CardDescription>
                      The name and color identify this resume in your workspace.
                      The PDF filename applies to its downloads.
                    </CardDescription>
                  </CardHeader>
                  <CardBody>
                    <CardContent>
                      {recoveryIssue("form")}
                      <fieldset disabled={state.saving || formReviewOpen}>
                        <ResumeIdentityFields
                          values={state.draft.values as ResumeIdentity}
                          onChange={(values) => controller.change(values)}
                          document={documentValue}
                          resume={activeResume}
                        />
                      </fieldset>
                    </CardContent>
                    <FormActions sticky error={state.error}>
                      <Button
                        variant="outline"
                        disabled={!controller.isDirty() || state.saving}
                        onClick={() =>
                          void controller
                            .cancel("form", staysOpen)
                            .then((outcome) => {
                              if (outcome.kind === "discarded")
                                focusFormHeading();
                            })
                        }
                      >
                        Cancel
                      </Button>
                      <Button
                        disabled={!controller.isDirty() || state.saving}
                        onClick={() =>
                          void controller
                            .save(false, "form", staysOpen)
                            .then((saved) => {
                              if (saved) focusFormHeading();
                            })
                        }
                      >
                        Save
                      </Button>
                    </FormActions>
                  </CardBody>
                </Card>
              ) : state.draft && !settingsDraft && destination !== "backups" ? (
                <section
                  className="flex flex-col gap-4"
                  aria-label="Editing form"
                  data-live-preview-editor={keepPreviewCurrent ? "" : undefined}
                  onClickCapture={(event) => {
                    if (
                      !(event.target instanceof HTMLElement) ||
                      !event.target.closest("[data-save-form]")
                    )
                      return;
                    const invalid =
                      event.currentTarget.querySelector<HTMLElement>(
                        '[aria-invalid="true"]',
                      );
                    if (invalid)
                      focusAndReveal(
                        invalid,
                        "nearest",
                        invalid.closest<HTMLElement>('[data-slot="field"]') ??
                          invalid,
                      );
                  }}
                >
                  <Card>
                    <CardHeader
                      variant="bar"
                      className="flex flex-wrap items-start justify-between gap-2"
                    >
                      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
                        <CardTitle
                          size="section"
                          className="flex flex-wrap items-center gap-2"
                          tabIndex={-1}
                          data-editing-form-heading
                        >
                          {formIconKind && (
                            <CareerSectionIcon
                              kind={formIconKind}
                              icon={formIcon}
                            />
                          )}
                          {formTitle}
                        </CardTitle>
                        <CardDescription>
                          {activeResume
                            ? `Editing this resume only · ${activeResume.language}`
                            : libraryDestination
                              ? "Reusable configuration only. Existing resumes keep independent copies."
                              : scope.startsWith("career-update/")
                                ? "Suggestions you selected. Nothing is saved until you Save."
                                : scope === "profile"
                                  ? "Shared contact details"
                                  : "Shared text and facts. Individual resumes can use customized wording."}
                        </CardDescription>
                      </div>
                      {activeResume && scope.startsWith("resume-layout/") && (
                        <LayoutPresetsDialog
                          document={documentValue}
                          values={state.draft.values}
                          dirty={controller.isDirty()}
                          disabled={state.saving || formReviewOpen}
                          onApply={(values, name) => {
                            controller.change(values);
                            // A preset that restores the saved layout leaves nothing to Save.
                            if (controller.isDirty()) notePreset(scope, name);
                            else setPresetNotice(null);
                          }}
                          onCapture={capturePreset}
                          onManage={() => navigate("presets")}
                        />
                      )}
                    </CardHeader>
                    <CardBody>
                      <CardContent className="flex flex-col gap-5">
                        {activeResume && scope.startsWith("resume-layout/") && (
                          <p
                            role="status"
                            className="text-sm text-muted-foreground empty:sr-only"
                          >
                            {presetNotice?.scope === scope &&
                            presetNotice.draftId === state.draft.draftId
                              ? `${presetNotice.name} applied to unsaved changes. Save to keep it.`
                              : ""}
                          </p>
                        )}
                        {recoveryIssue("form")}
                        {formArchive && (
                          <Button
                            variant="outline"
                            className="self-start"
                            disabled={state.saving}
                            onClick={() => toggleRecordArchive(formArchive)}
                          >
                            Restore {formArchive.kind} to edit
                          </Button>
                        )}
                        <fieldset
                          disabled={
                            state.saving ||
                            formReviewOpen ||
                            Boolean(formArchive)
                          }
                          className="flex flex-col gap-4"
                        >
                          {scope.startsWith("preset/") ? (
                            <SetupEditor
                              values={state.draft.values}
                              onChange={(values) => controller.change(values)}
                            />
                          ) : activeResume &&
                            scope.startsWith("resume-layout/") ? (
                            <>
                              <LayoutFields
                                focusField={
                                  issueFocus?.scope === "resume-layout"
                                    ? issueFocus.fieldId
                                    : undefined
                                }
                                defaults={layoutDefaults(
                                  resumeLayoutSchema.safeParse(
                                    state.draft.baseline,
                                  ).success
                                    ? state.draft.baseline
                                    : activeResume.layout,
                                )}
                                resumeLayout
                                values={state.draft.values}
                                onChange={(values) => controller.change(values)}
                                contacts={profileContactLabels(
                                  documentValue,
                                  activeResume,
                                  resumeLayoutSchema.safeParse(
                                    state.draft.values,
                                  ).data?.contactLocation,
                                )}
                                editContacts={() =>
                                  navigate(`resume-content/${activeResume.id}`)
                                }
                                entries={{
                                  document: documentValue,
                                  resume: activeResume,
                                  onDraggingChange:
                                    preview.coordinator.setSorting,
                                }}
                              />
                            </>
                          ) : activeResume &&
                            scope.startsWith("resume-wording/") &&
                            careerDocumentSchema.shape.resumes.element.shape.overrides.safeParse(
                              state.draft.values,
                            ).success ? (
                            <ResumeWordingEditor
                              preview={preview.coordinator}
                              document={documentValue}
                              resume={activeResume}
                              values={
                                state.draft.values as CareerResume["overrides"]
                              }
                              onChange={(values) => controller.change(values)}
                              navigate={navigate}
                              focusRequest={
                                issueFocus?.resumeId === activeResume.id
                                  ? issueFocus
                                  : null
                              }
                            />
                          ) : scope.startsWith("career-update/") ? (
                            <CareerUpdateEditor
                              key={state.draft.draftId}
                              draft={state.draft}
                              document={documentValue}
                              language={contentLanguage}
                              disabled={state.saving || Boolean(formArchive)}
                              error={updateError}
                              onChange={(parts) => controller.change(parts)}
                              onRemove={removeFromCareerUpdate}
                              editor={({ part, document, onChange }) => (
                                <DraftEditor
                                  disabled={state.saving}
                                  scope={part.scope}
                                  values={part.values}
                                  document={document}
                                  language={contentLanguage}
                                  onChange={onChange}
                                />
                              )}
                            />
                          ) : (
                            <DraftEditor
                              preview={preview.coordinator}
                              focusRequest={
                                issueFocus?.scope === "resume-content"
                                  ? issueFocus
                                  : null
                              }
                              disabled={state.saving || Boolean(formArchive)}
                              key={state.draft.draftId}
                              scope={state.draft.scope}
                              values={state.draft.values}
                              document={documentValue}
                              language={contentLanguage}
                              onChange={(values) => {
                                if (!formArchive) controller.change(values);
                              }}
                              onCreateEvidence={createEvidence}
                              onOpenEntry={(entryId) =>
                                navigate(`entry/${entryId}`)
                              }
                            />
                          )}
                        </fieldset>
                        {formConflict &&
                          !formReviewOpen &&
                          !(
                            formConflict.saved === undefined &&
                            !formConflict.replaced
                          ) && (
                            <ConflictPanel
                              conflict={formConflict}
                              disabled={state.saving}
                              comparison={
                                scope.startsWith("career-update/") ? (
                                  <p>
                                    The records that changed are marked above.
                                  </p>
                                ) : undefined
                              }
                              onKeepDraft={() => controller.reconcile()}
                              onUseSaved={() =>
                                void controller.cancel("form", staysOpen)
                              }
                              onExport={exportRecovery}
                            />
                          )}
                        {state.draft.scope.startsWith("resume") &&
                          readScope(documentValue, state.draft.scope) ===
                            undefined && (
                            <FieldGroup>
                              <p>
                                The original resume is missing. Restore this
                                scope as a new independent resume in a chosen
                                language, or export recovery. The original
                                recovery is retained.
                              </p>
                              {documentValue.languages
                                .filter((item) => item.active)
                                .map((item) => (
                                  <Button
                                    key={item.tag}
                                    variant="outline"
                                    onClick={() =>
                                      void controller
                                        .restoreResumeAsNew(item.tag)
                                        .then((opened) => {
                                          if (opened)
                                            navigate(
                                              controller.getSnapshot().draft!
                                                .scope,
                                            );
                                        })
                                    }
                                  >
                                    Restore as new resume · {item.tag}
                                  </Button>
                                ))}
                            </FieldGroup>
                          )}
                        {!state.draft.scope.startsWith("resume") &&
                          readScope(documentValue, state.draft.scope) ===
                            undefined && (
                            <FieldGroup>
                              <p>
                                Original record missing. Choose an explicit
                                section for Restore as new; no commit happens
                                until Save.
                              </p>
                              {documentValue.sections.map((section) => (
                                <Button
                                  key={section.id}
                                  variant="outline"
                                  onClick={() => {
                                    const parsed = entrySchema.safeParse(
                                      state.draft!.values,
                                    );
                                    if (parsed.success)
                                      controller.restoreAsNew(
                                        section.id,
                                        duplicateEntry(parsed.data),
                                      );
                                    else
                                      setLocalError(
                                        "Recovery is not a valid entry. Export it and edit its values before restoring as new.",
                                      );
                                  }}
                                >
                                  Restore as new in{" "}
                                  {section.name || section.kind}
                                </Button>
                              ))}
                            </FieldGroup>
                          )}
                      </CardContent>
                      <FormActions
                        sticky={!formArchive}
                        error={state.error}
                        status={
                          controller.isDirty()
                            ? state.recoveryStatus
                            : "No unsaved changes"
                        }
                      >
                        {!formArchive &&
                          ((state.storageMode !== "durable" &&
                            state.storageMode !== "account") ||
                            (state.saveStatus.kind === "failed" &&
                              (state.saveStatus.reason === "storage" ||
                                state.saveStatus.reason === "offline"))) && (
                            <Button
                              variant="outline"
                              disabled={state.saving || formReviewOpen}
                              onClick={() =>
                                void controller
                                  .save(true, "form", staysOpen)
                                  .then((saved) => {
                                    if (saved) setPresetNotice(null);
                                  })
                              }
                            >
                              Save in this tab only
                            </Button>
                          )}
                        <Button
                          disabled={
                            (!controller.isDirty() &&
                              !restoredDraft &&
                              !/^(new-entry|new-section|language-evidence)\//.test(
                                scope,
                              )) ||
                            state.saving
                          }
                          variant="outline"
                          onClick={() =>
                            void controller
                              .cancel("form", staysOpen)
                              .then((outcome) => {
                                if (outcome.kind !== "discarded") return;
                                if (staysOpen) focusFormHeading();
                                else if (scope.startsWith("career-update/"))
                                  leaveCareerUpdate();
                                else
                                  navigate(
                                    typeof evidenceReturn === "string"
                                      ? `entry/${evidenceReturn}`
                                      : scope.startsWith("resume/")
                                        ? "resumes"
                                        : scope.startsWith("preset/")
                                          ? "presets"
                                          : activeResume
                                            ? destination
                                            : contextSection
                                              ? `list/${contextSection.id}`
                                              : "overview",
                                  );
                              })
                          }
                        >
                          {state.orderDraft ? "Cancel entry" : "Cancel"}
                        </Button>
                        <Button
                          data-save-form
                          disabled={
                            !controller.isDirty() ||
                            state.saving ||
                            Boolean(formArchive)
                          }
                          onClick={() =>
                            void controller
                              .save(false, "form", staysOpen)
                              .then((saved) => {
                                if (!saved) return;
                                setPresetNotice(null);
                                if (scope.startsWith("career-update/"))
                                  announceCareerUpdate();
                                if (staysOpen) focusFormHeading();
                                else
                                  navigate(
                                    typeof evidenceReturn === "string"
                                      ? `entry/${evidenceReturn}`
                                      : scope.startsWith("resume/")
                                        ? controller
                                            .getSnapshot()
                                            .head!.document.resumes.some(
                                              (resume) => resume.id === scopeId,
                                            )
                                          ? `resume-content/${scopeId}`
                                          : "resumes"
                                        : scope.startsWith("preset/")
                                          ? "presets"
                                          : activeResume
                                            ? destination
                                            : contextSection
                                              ? `list/${contextSection.id}`
                                              : "overview",
                                  );
                              })
                          }
                        >
                          {state.draft?.operationId &&
                          !state.saving &&
                          !formConflict &&
                          state.storageMode === "account"
                            ? "Retry save"
                            : state.orderDraft
                              ? "Save entry"
                              : "Save"}
                        </Button>
                      </FormActions>
                    </CardBody>
                  </Card>
                </section>
              ) : destination === "backups" ? (
                dataPanel
              ) : listSection ? null : (
                <CareerOverview
                  document={documentValue}
                  navigate={navigate}
                  actions={careerActions}
                />
              )}
            </ResumeViewTabs>
            <Dialog open={addingSection} onOpenChange={setAddingSection}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add section</DialogTitle>
                  <DialogDescription>
                    Choose a section for your shared career information.
                  </DialogDescription>
                </DialogHeader>
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="new-section-kind">
                      New section kind
                    </FieldLabel>
                    <Select
                      value={kind}
                      items={SECTION_KINDS.map((value) => ({
                        value,
                        label: value.charAt(0).toUpperCase() + value.slice(1),
                      }))}
                      onValueChange={(value) => {
                        if (value) setKind(value);
                      }}
                    >
                      <SelectTrigger id="new-section-kind">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {SECTION_KINDS.map((value) => (
                            <SelectItem key={value} value={value}>
                              <CareerSectionIcon kind={value} />
                              {value.charAt(0).toUpperCase() + value.slice(1)}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    {kind === "languages" && (
                      <FieldDescription>
                        Languages you speak, with optional proficiency and test
                        results. Settings › Content languages controls the
                        languages you write resumes in.
                      </FieldDescription>
                    )}
                  </Field>
                </FieldGroup>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setAddingSection(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    disabled={documentValue.sections.length >= 100}
                    onClick={() => {
                      const section = {
                        id: crypto.randomUUID(),
                        kind,
                        icon: defaultSectionIcons[kind],
                        name: kind.charAt(0).toUpperCase() + kind.slice(1),
                        heading: {},
                        archived: false,
                      };
                      setAddingSection(false);
                      navigate(`new-section/${section.id}`, section);
                    }}
                  >
                    Create section
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Dialog
              open={Boolean(guard)}
              onOpenChange={(open) => {
                if (!open) {
                  guard?.onCancel?.();
                  setGuard(null);
                }
              }}
            >
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {guard?.targets[0] === "order"
                      ? "Unsaved entry order"
                      : "Unsaved form"}
                  </DialogTitle>
                  <DialogDescription>
                    {guard?.proposalNavigation
                      ? `Save your changes before opening ${guard.proposalNavigation} to stage the selected suggestions.`
                      : guard?.issueNavigation
                        ? "Save your changes before opening the editor for this issue."
                        : guard?.targets[0] === "order"
                          ? "Save or discard the pending entry order before leaving this section. Cancel keeps editing."
                          : "Save or discard this form's changes before leaving it. Cancel keeps editing."}
                  </DialogDescription>
                </DialogHeader>
                {guard &&
                  (state.error ||
                    (guard.targets[0] === "order" && state.orderError)) && (
                    <p role="alert" className="text-sm text-destructive">
                      {guard.targets[0] === "order"
                        ? state.orderError
                        : state.error}
                    </p>
                  )}
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => {
                      guard?.onCancel?.();
                      setGuard(null);
                    }}
                  >
                    {guard?.issueNavigation ? "Keep editing" : "Cancel"}
                  </Button>
                  {!guard?.issueNavigation && (
                    <Button
                      variant="outline"
                      disabled={state.saving}
                      onClick={() => void resolveGuard(false)}
                    >
                      Discard
                    </Button>
                  )}
                  {guardArchive && (
                    <Button
                      variant="outline"
                      disabled={state.saving}
                      onClick={() =>
                        void controller.setRecordArchived(guardArchive, false)
                      }
                    >
                      Restore {guardArchive.kind} to edit
                    </Button>
                  )}
                  <Button
                    disabled={state.saving || Boolean(guardArchive)}
                    onClick={() => void resolveGuard(true)}
                  >
                    {guard?.issueNavigation ? "Save and go" : "Save"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <DeleteResume
              review={state.resumeReview}
              controller={controller}
              account={accountMode}
            />
            {state.recordDeletion && recordRecoveryClosed && (
              <Button
                variant="outline"
                className="self-start"
                onClick={() => setRecordRecoveryClosed(false)}
              >
                Resolve pending deletion
              </Button>
            )}
            {deleteTarget && (
              <DeleteCareerRecord
                account={accountMode}
                label={deleteLabel}
                impact={deleteReview?.impact}
                attempt={deleteReview?.attempt}
                pending={Boolean(pendingDelete)}
                busy={state.saving || Boolean(deleteReview?.busy)}
                notice={
                  pendingDelete ? state.error : (deleteReview?.notice ?? "")
                }
                onCancel={() => {
                  deleteReviewVersion.current++;
                  setDeleteReview(null);
                  if (pendingDelete) setRecordRecoveryClosed(true);
                  else focusCareerAction(deleteTarget, documentValue, "cancel");
                }}
                onArchive={() => {
                  setDeleteReview(null);
                  if (!deleteReview?.impact?.archived)
                    toggleRecordArchive(deleteTarget);
                  else focusCareerAction(deleteTarget, documentValue, "cancel");
                }}
                onDelete={() => void confirmRecordDelete()}
                onResolve={(action) => void resolveRecordDelete(action)}
              />
            )}
            <WorkspaceReplacementDialog
              review={review}
              saving={state.saving}
              stale={staleReview}
              error={
                retryUnconfirmed
                  ? "Your account did not confirm this change. Retry from this review to check the same request."
                  : reviewedCopyUnavailable
                    ? `${PREVIOUS_WORKSPACE_UNAVAILABLE} Close this review to see the current workspace options.`
                    : staleReview
                      ? "Saved content changed since this review. Close it and review the current workspace again."
                      : (reviewFailure?.message ?? "")
              }
              progress={replacementProgress}
              onClose={() => {
                setReview(null);
                void controller.discardStagedImport();
              }}
              onConfirm={() => void confirmWorkspaceReview()}
            />
          </CareerWorkspaceShell>
        )}
      </ResumeManager>
    </div>
  );
}
