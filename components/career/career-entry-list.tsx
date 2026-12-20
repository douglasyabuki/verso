"use client";

import { Eye, Pencil } from "lucide-react";
import { useState } from "react";

import { CareerTextField } from "@/components/career/career-fields";
import { FormActions } from "@/components/career/form-actions";
import {
  createEntryQuickAction,
  entryQuickActions,
} from "@/components/career/quick-actions";
import { SortableItemLayout } from "@/components/editor/sortable-item-layout";
import { SortableList, SortableRow } from "@/components/editor/sortable-list";
import { ContentStatusBadge } from "@/components/shared/semantic-badges/content-status-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardBody,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InfoHint } from "@/components/ui/info-hint";
import { QuickActionsMenu } from "@/components/ui/quick-actions";
import { wordingText } from "@/lib/career/wording";
import { reorderVisible } from "@/lib/ordering";
import type { CareerEntry, CareerSection } from "@/types-and-constants/career";

/** Identify a career entry in the current wording language.
 * @param entry Shared career entry.
 * @param language Current content language.
 * @returns Editor name or the first populated display field.
 * @example careerEntryLabel(entry, "en-US")
 */
export function careerEntryLabel(entry: CareerEntry, language: string): string {
  return (
    entry.name ||
    entry.fields.find((field) => field.wording[language])?.wording[language] ||
    "Untitled entry"
  );
}

export function CareerEntryList({
  section,
  language,
  selectedId,
  visit,
  onOpen,
  onCreate,
  onDuplicate,
  onArchive,
  onDelete,
  onRestoreSection,
  ids,
  revision,
  dirty,
  saving,
  showFooter,
  recoveryStatus,
  error,
  onBeforeReorder,
  onReorder,
  onSave,
  onCancel,
}: {
  section: CareerSection;
  language: string;
  selectedId?: string;
  visit: number;
  onOpen: (entry: CareerEntry) => void;
  onCreate: () => void;
  onDuplicate: (entry: CareerEntry) => void;
  onArchive: (entry: CareerEntry) => void;
  onDelete: (entry: CareerEntry) => void;
  onRestoreSection: () => void;
  ids: string[];
  revision: object;
  dirty: boolean;
  saving: boolean;
  showFooter: boolean;
  recoveryStatus: string;
  /** Why the last order Save or Cancel failed. */
  error?: string;
  onBeforeReorder: () => boolean;
  onReorder: (ids: string[]) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState("");
  const openArchived = section.entries.some(
    (entry) => entry.id === selectedId && entry.archived,
  );
  const [filter, setFilter] = useState({ visit, archived: openArchived });
  if (filter.visit !== visit)
    setFilter({ visit, archived: openArchived || filter.archived });
  const archived = filter.archived;
  // Card selection is presentation state and survives switching to the order draft.
  const [retainedSelectedId, setRetainedSelectedId] = useState(selectedId);
  if (selectedId && selectedId !== retainedSelectedId) {
    setRetainedSelectedId(selectedId);
  }
  const currentId = selectedId ?? retainedSelectedId;
  const create = createEntryQuickAction(section, saving, onCreate);
  const CreateIcon = create.icon;
  const visible = ids
    .flatMap((id) => {
      const entry = section.entries.find((candidate) => candidate.id === id);
      return entry ? [entry] : [];
    })
    .filter(
      (entry) =>
        (archived || !entry.archived) &&
        (!query ||
          [
            entry.name,
            ...entry.fields.flatMap((field) => [
              field.fact,
              ...Object.values(field.wording),
            ]),
            ...entry.achievements.flatMap((item) =>
              Object.values(item.wording).map(wordingText),
            ),
            ...entry.links.flatMap((link) => [
              link.url,
              ...Object.values(link.label),
            ]),
          ]
            .join(" ")
            .toLocaleLowerCase()
            .includes(query.toLocaleLowerCase())),
    );
  return (
    <Card data-career-entry-list>
      <CardHeader variant="bar">
        <CardTitle size="section" className="flex items-center gap-1.5">
          Entries{" "}
          <InfoHint label="career entries" size="lg">
            Career details are shared by resumes. Library order is independent
            of resume order. Saves apply only to the form being edited.
          </InfoHint>
        </CardTitle>
        <CardDescription>
          {section.entries.filter((entry) => !entry.archived).length} active ·{" "}
          {section.entries.filter((entry) => entry.archived).length} archived
          entries
        </CardDescription>
        <CardAction>
          {section.archived ? (
            <Button
              variant="outline"
              disabled={saving}
              onClick={onRestoreSection}
            >
              Restore section to edit
            </Button>
          ) : (
            <Button onClick={create.onSelect} disabled={create.disabled}>
              <CreateIcon data-icon="inline-start" />
              {create.label}
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardBody>
        <CardContent>
          <FieldGroup>
            <CareerTextField
              label="Search entries"
              value={query}
              onChange={setQuery}
              type="search"
              placeholder="Name, organization, title, or achievement"
              hint="Searches saved entry content across all content languages."
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Field orientation="horizontal">
                <Checkbox
                  id={`archived-${section.id}`}
                  checked={archived}
                  onCheckedChange={(archived) => setFilter({ visit, archived })}
                />
                <FieldLabel htmlFor={`archived-${section.id}`}>
                  Include archived entries
                </FieldLabel>
              </Field>
              <span className="text-xs text-muted-foreground">
                {visible.length} of {section.entries.length} entries
              </span>
            </div>
            <fieldset disabled={saving} className="min-w-0">
              <SortableList
                scope={`entries/${section.id}`}
                revision={revision}
                contextKey={JSON.stringify([query, archived])}
                items={
                  section.archived
                    ? []
                    : visible.map((entry) => ({
                        id: entry.id,
                        label: careerEntryLabel(entry, language),
                      }))
                }
                selectedId={currentId}
                onBeforeReorder={onBeforeReorder}
                onReorder={(source, target) => {
                  const next = [...ids];
                  reorderVisible(
                    next,
                    visible.map((entry) => entry.id),
                    source,
                    target,
                    (id) => id,
                  );
                  onReorder(next);
                }}
              >
                <div
                  role="region"
                  aria-label="Career entries"
                  className="flex min-w-0 flex-col gap-3 p-1"
                >
                  {visible.map((entry) => {
                    const subtitle = entry.fields
                      .filter((field) =>
                        ["organization", "institution", "location"].includes(
                          field.key,
                        ),
                      )
                      .map((field) => field.wording[language])
                      .filter(Boolean)
                      .join(" \u00b7 ");
                    return (
                      <SortableRow
                        key={entry.id}
                        id={entry.id}
                        label={careerEntryLabel(entry, language)}
                        surface="standard"
                        current={entry.id === currentId}
                        className="rounded-xl border p-3 text-card-foreground shadow-sm"
                      >
                        {({ dragHandle, orderButtons }) => (
                          <SortableItemLayout dragHandle={dragHandle}>
                            <div
                              data-quick-actions-row
                              className="flex flex-wrap items-start justify-between gap-2"
                            >
                              <button
                                type="button"
                                data-career-row={entry.id}
                                className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-1 rounded-lg px-2.5 py-1 text-left text-sm whitespace-normal outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                aria-current={
                                  entry.id === currentId ? "true" : undefined
                                }
                                onClick={() => onOpen(entry)}
                              >
                                <span className="font-medium">
                                  {careerEntryLabel(entry, language)}
                                </span>
                                {subtitle && (
                                  <span className="text-xs text-muted-foreground">
                                    {subtitle}
                                  </span>
                                )}
                                {entry.archived && (
                                  <ContentStatusBadge state="archived" />
                                )}
                              </button>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={`${section.archived || entry.archived ? "Open" : "Edit"} ${careerEntryLabel(entry, language)}`}
                                  onClick={() => onOpen(entry)}
                                >
                                  {section.archived || entry.archived ? (
                                    <Eye aria-hidden="true" />
                                  ) : (
                                    <Pencil aria-hidden="true" />
                                  )}
                                </Button>
                                {!section.archived && orderButtons}
                                <QuickActionsMenu
                                  actions={entryQuickActions(section, entry, {
                                    duplicate: () => onDuplicate(entry),
                                    archive: () => onArchive(entry),
                                    remove: () => onDelete(entry),
                                    busy: saving,
                                  })}
                                  trigger={
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={`Actions for ${careerEntryLabel(entry, language)}`}
                                    />
                                  }
                                />
                              </div>
                            </div>
                          </SortableItemLayout>
                        )}
                      </SortableRow>
                    );
                  })}
                  {!visible.length && (
                    <p className="py-3 text-sm text-muted-foreground">
                      {query
                        ? "No matching entries."
                        : section.archived
                          ? "No entries to show."
                          : `Nothing here yet. Use ${create.label} to start building this section.`}
                    </p>
                  )}
                </div>
              </SortableList>
            </fieldset>
          </FieldGroup>
        </CardContent>
        {showFooter && (!section.archived || dirty) && (
          <FormActions
            sticky={dirty}
            error={error}
            status={
              dirty ? recoveryStatus : "Order changes are saved only with Save."
            }
          >
            <Button
              variant="outline"
              disabled={!dirty || saving}
              onClick={onCancel}
            >
              Cancel order
            </Button>
            <Button
              disabled={!dirty || saving || section.archived}
              onClick={onSave}
            >
              Save order
            </Button>
          </FormActions>
        )}
      </CardBody>
    </Card>
  );
}

export function CareerOrderEditor({
  ids,
  records,
  onChange,
  scope,
}: {
  ids: string[];
  records: { id: string; name: string; archived?: boolean }[];
  onChange: (ids: string[]) => void;
  scope: string;
}) {
  const visible = ids.flatMap((id) => {
    const record = records.find((item) => item.id === id);
    return record ? [record] : [];
  });
  return (
    <FieldGroup>
      <p className="text-xs text-muted-foreground">
        Order stays in this draft until Save. Cancel restores the entire order.
      </p>
      <SortableList
        scope={scope}
        revision={ids}
        items={visible.map((record) => ({
          id: record.id,
          label: record.name || "Untitled",
        }))}
        onReorder={(source, target) => {
          const next = [...ids];
          reorderVisible(
            next,
            visible.map((record) => record.id),
            source,
            target,
            (id) => id,
          );
          onChange(next);
        }}
      >
        <div className="flex flex-col gap-2">
          {visible.map((record) => (
            <SortableRow
              key={record.id}
              id={record.id}
              label={record.name || "Untitled"}
              surface="standard"
              className="rounded-xl border py-2"
            >
              {({ dragHandle, orderButtons }) => (
                <SortableItemLayout dragHandle={dragHandle}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 py-1 text-sm leading-5 font-medium">
                      <span className="min-w-0 wrap-anywhere">
                        {record.name || "Untitled"}
                      </span>
                      {record.archived && (
                        <ContentStatusBadge state="archived" />
                      )}
                    </span>
                    {orderButtons}
                  </div>
                </SortableItemLayout>
              )}
            </SortableRow>
          ))}
        </div>
      </SortableList>
    </FieldGroup>
  );
}
