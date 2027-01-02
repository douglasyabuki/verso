import {
  Archive,
  ArchiveRestore,
  Columns2,
  Copy,
  Download,
  Eye,
  FileDiff,
  FileUp,
  Globe,
  Languages,
  Link2Off,
  ListOrdered,
  Palette,
  Pencil,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";

import type { ResumeActions } from "@/components/career/resume-workspace";
import type { QuickAction } from "@/components/ui/quick-actions";
import { CAREER_TERMS } from "@/lib/career/terminology";
import type {
  CareerDocument,
  CareerEntry,
  CareerResume,
  CareerSection,
} from "@/types-and-constants/career";

export type CareerNavigationAction = (
  destination: string,
  entry?: CareerEntry,
) => void;

/** Workspace commands the sidebar and page headers expose as quick actions. */
export type CareerActions = {
  addSection: () => void;
  createEntry: (sectionId: string, open: CareerNavigationAction) => void;
  toggleSectionArchived: (sectionId: string) => void;
  deleteSection: (sectionId: string) => void;
  createLibraryItem: () => void;
  /** Open the Career details handoff, sharing only this section when one is given. */
  manageWithAi: (sectionId?: string) => void;
  /** A Save is running; commands are unavailable until it settles. */
  busy: boolean;
};

const busyHint = "Wait for the current Save to finish.";

/** Navigation-only action for a destination row. */
export function openAction(open: () => void): QuickAction {
  return { key: "open", label: "Open/Edit", icon: Pencil, onSelect: open };
}

export function createEntryQuickAction(
  section: CareerSection,
  busy: boolean,
  onSelect: () => void,
): QuickAction {
  return {
    key: "create-entry",
    label: CAREER_TERMS[section.kind].addEntry,
    icon: Plus,
    disabled: busy || section.archived || section.entries.length >= 300,
    hint: busy
      ? busyHint
      : section.archived
        ? "Restore section to edit."
        : "Limit of 300 entries reached.",
    onSelect,
  };
}

/** Resume menu: edits and copies first, Delete last after a divider. */
export function resumeQuickActions(
  document: CareerDocument,
  resume: CareerResume,
  actions: ResumeActions,
): QuickAction[] {
  const full = document.resumes.length >= 120;
  const otherLanguage = document.languages.some(
    (item) => item.active && item.tag !== resume.language,
  );
  return [
    {
      key: "edit",
      label: "Edit properties",
      icon: Settings2,
      onSelect: () => actions.edit(resume),
    },
    {
      ...compareAction(document, actions.saving),
      label: "Compare",
      onSelect: () => actions.compare(resume),
    },
    {
      key: "review-with-ai",
      label: "Review with your AI",
      icon: Sparkles,
      onSelect: () => actions.reviewWithAi(resume),
    },
    {
      key: "import-review-proposals",
      label: "Import review proposals",
      icon: FileUp,
      onSelect: () => actions.importReviewProposals(resume),
    },
    {
      key: "duplicate",
      label: "Duplicate",
      icon: Copy,
      disabled: full,
      hint: "Limit of 120 resumes reached.",
      onSelect: () => actions.duplicate(resume),
    },
    {
      key: "copy",
      label: "Create copy in another language",
      icon: Languages,
      disabled: full || !otherLanguage,
      hint: full
        ? "Limit of 120 resumes reached."
        : "Activate another content language first.",
      onSelect: () => actions.copy(resume),
    },
    ...(actions.useLayoutForBlankResumes
      ? [
          {
            key: "blank-defaults",
            label: "Use saved layout for new blank resumes",
            icon: Palette,
            disabled: actions.saving,
            hint: busyHint,
            onSelect: () => actions.useLayoutForBlankResumes?.(resume),
          },
        ]
      : []),
    {
      key: "delete",
      label: "Delete resume",
      icon: Trash2,
      destructive: true,
      onSelect: () => actions.delete(resume),
    },
  ];
}

/** The Versions card's create command, disabled with its reason while a Save runs or the saved resume cannot become a version.
 * @param saving Whether a Save is in progress.
 * @param blocker Why the saved resume cannot be captured, or null.
 * @returns Create version, ready for a header button.
 * @example createVersionAction(false, versionBlocker(head.document, resume.id))
 */
export function createVersionAction(
  saving: boolean,
  blocker: string | null,
): Omit<QuickAction, "onSelect"> {
  return {
    key: "create-version",
    label: "Create version",
    icon: Plus,
    disabled: saving || Boolean(blocker),
    hint: saving ? busyHint : (blocker ?? undefined),
  };
}

/** Version row: compare, preview, download, rename and sharing actions, followed by destructive actions. */
export function versionQuickActions(
  count: number,
  busy: boolean,
  actions: {
    compare: () => void;
    compareCurrent: () => void;
    preview: () => void;
    download: () => void;
    rename: () => void;
    delete: () => void;
  },
  sharing?: {
    shared: boolean;
    open: () => void;
    copy: () => void;
    stop: () => void;
  },
): QuickAction[] {
  return [
    {
      key: "compare",
      label: "Compare",
      icon: Columns2,
      disabled: count < 2,
      hint: "Create at least two versions to compare.",
      onSelect: actions.compare,
    },
    {
      key: "compare-current",
      label: "Compare with current saved resume",
      icon: FileDiff,
      onSelect: actions.compareCurrent,
    },
    {
      key: "preview",
      label: "Preview PDF",
      icon: Eye,
      onSelect: actions.preview,
    },
    {
      key: "download",
      label: "Download PDF",
      icon: Download,
      onSelect: actions.download,
    },
    {
      key: "rename",
      label: "Rename",
      icon: Pencil,
      disabled: busy,
      hint: busyHint,
      onSelect: actions.rename,
    },
    ...(sharing
      ? [
          {
            key: "share",
            label: sharing.shared ? "Public link" : "Share PDF",
            icon: Globe,
            onSelect: sharing.open,
          },
          ...(sharing.shared
            ? [
                {
                  key: "copy-link",
                  label: "Copy link",
                  icon: Copy,
                  onSelect: sharing.copy,
                },
                {
                  key: "stop-sharing",
                  label: "Stop sharing",
                  icon: Link2Off,
                  destructive: true,
                  onSelect: sharing.stop,
                },
              ]
            : []),
        ]
      : []),
    {
      key: "delete",
      label: "Delete version",
      icon: Trash2,
      destructive: true,
      disabled: busy,
      hint: busyHint,
      onSelect: actions.delete,
    },
  ];
}

/** Shared Career details section actions. */
export function sectionQuickActions(
  section: CareerSection,
  actions: CareerActions,
  open: CareerNavigationAction,
  { includeCreateEntry = false, openLabel = "Open/Edit" } = {},
): QuickAction[] {
  return [
    {
      ...openAction(() => open(`list/${section.id}`)),
      label: section.archived ? "Open section" : openLabel,
    },
    ...(includeCreateEntry
      ? [
          createEntryQuickAction(section, actions.busy, () =>
            actions.createEntry(section.id, open),
          ),
        ]
      : []),
    ...(section.archived
      ? []
      : [
          {
            key: "ai",
            label: "Manage with your AI",
            icon: Sparkles,
            onSelect: () => actions.manageWithAi(section.id),
          },
        ]),
    {
      key: "properties",
      label: section.archived ? "View properties" : "Edit properties",
      icon: Settings2,
      onSelect: () => open(`section/${section.id}`),
    },
    {
      key: "archive",
      label: section.archived ? "Restore section" : "Archive section",
      icon: section.archived ? ArchiveRestore : Archive,
      disabled: actions.busy,
      hint: busyHint,
      onSelect: () => actions.toggleSectionArchived(section.id),
    },
    {
      key: "delete",
      label: "Delete section",
      icon: Trash2,
      disabled: actions.busy,
      destructive: true,
      onSelect: () => actions.deleteSection(section.id),
    },
  ];
}

/** Shared Career details entry actions for a list row or open editor. */
export function entryQuickActions(
  section: CareerSection,
  entry: CareerEntry,
  {
    duplicate,
    archive,
    remove,
    busy,
  }: {
    duplicate: () => void;
    archive: () => void;
    remove: () => void;
    busy: boolean;
  },
): QuickAction[] {
  return [
    ...(!section.archived && !entry.archived
      ? [
          {
            key: "duplicate",
            label: "Duplicate entry",
            icon: Copy,
            onSelect: duplicate,
            disabled: busy || section.entries.length >= 300,
          },
        ]
      : []),
    ...(!section.archived || entry.archived
      ? [
          {
            key: "archive",
            label: entry.archived ? "Restore entry" : "Archive entry",
            icon: entry.archived ? ArchiveRestore : Archive,
            disabled: busy,
            onSelect: archive,
          },
        ]
      : []),
    {
      key: "delete",
      label: "Delete entry",
      icon: Trash2,
      destructive: true,
      disabled: busy,
      onSelect: remove,
    },
  ];
}

/** Career details collection header (right-click) and overview menu. */
export function careerDetailsQuickActions(
  document: CareerDocument,
  actions: CareerActions,
  open: (destination: string) => void,
): QuickAction[] {
  return [
    openAction(() => open("overview")),
    {
      key: "add",
      label: "Add section",
      icon: Plus,
      disabled: document.sections.length >= 100,
      hint: "Limit of 100 sections reached.",
      onSelect: actions.addSection,
    },
    {
      key: "order",
      label: "Edit section order",
      icon: ListOrdered,
      onSelect: () => open("sections"),
    },
    {
      key: "ai",
      label: "Manage with your AI",
      icon: Sparkles,
      onSelect: () => actions.manageWithAi(),
    },
  ];
}

/** Layout presets row. */
export function libraryQuickActions(
  document: CareerDocument,
  actions: CareerActions,
  open: (destination: string) => void,
): QuickAction[] {
  return [
    openAction(() => open("presets")),
    {
      key: "create",
      label: "Create preset",
      icon: Plus,
      disabled: actions.busy || document.presets.length >= 100,
      hint: actions.busy ? busyHint : "Limit of 100 presets reached.",
      onSelect: () => actions.createLibraryItem(),
    },
  ];
}

/** Management actions for a saved layout preset. */
export function libraryItemQuickActions(
  count: number,
  busy: boolean,
  actions: { edit: () => void; duplicate: () => void; delete: () => void },
): QuickAction[] {
  return [
    {
      key: "edit",
      label: "Edit",
      icon: Pencil,
      disabled: busy,
      hint: busyHint,
      onSelect: actions.edit,
    },
    {
      key: "duplicate",
      label: "Duplicate",
      icon: Copy,
      disabled: busy || count >= 100,
      hint: busy ? busyHint : "Limit of 100 presets reached.",
      onSelect: actions.duplicate,
    },
    {
      key: "delete",
      label: "Delete",
      icon: Trash2,
      disabled: busy,
      hint: busyHint,
      destructive: true,
      onSelect: actions.delete,
    },
  ];
}

function compareAction(
  document: CareerDocument,
  busy: boolean,
): Omit<QuickAction, "onSelect"> {
  return {
    key: "compare",
    label: "Compare resumes",
    icon: Columns2,
    disabled: busy || document.resumes.length < 2,
    hint: busy ? busyHint : "Create at least two resumes to compare.",
  };
}

/** Collection commands shared by the Resumes page and sidebar heading. */
export function resumeCollectionActions(
  document: CareerDocument,
  busy: boolean,
): {
  create: Omit<QuickAction, "onSelect">;
  compare: Omit<QuickAction, "onSelect">;
} {
  const full = document.resumes.length >= 120;
  return {
    create: {
      key: "create",
      label: "Create resume",
      icon: Plus,
      disabled: busy || full || !document.languages.some((item) => item.active),
      hint: busy
        ? busyHint
        : full
          ? "Limit of 120 resumes reached."
          : "Activate a content language first.",
    },
    compare: compareAction(document, busy),
  };
}
