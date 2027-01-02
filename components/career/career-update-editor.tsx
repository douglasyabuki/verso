"use client";

import { type ReactNode, useDeferredValue, useMemo, useState } from "react";

import { ResumeImpactList } from "@/components/career/career-impact-review";
import {
  DraftChanges,
  updatePartName,
} from "@/components/career/scope-comparison";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
import { reviewUpdateImpact } from "@/lib/career/career-impact";
import {
  changedUpdateScopes,
  projectCareerUpdate,
} from "@/lib/career/career-update";
import { careerUpdateParts, readScope } from "@/lib/career/model";
import type {
  CareerDocument,
  CareerDraft,
  CareerUpdatePart,
} from "@/types-and-constants/career";

/** Say which resumes the update changes, before it is saved. */
function UpdateImpact({
  document,
  values,
}: {
  document: CareerDocument;
  values: unknown;
}) {
  // Comparing every resume is slower than typing.
  const settled = useDeferredValue(values);
  const impact = useMemo(
    () => reviewUpdateImpact(document, careerUpdateParts(settled) ?? []),
    [document, settled],
  );
  return (
    <section
      aria-label="Impact on your resumes"
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-muted/50 p-4 text-sm wrap-anywhere"
    >
      <h3 className="font-medium">Impact on your resumes</h3>
      {"error" in impact ? (
        <p role="alert">This update can’t be saved yet. {impact.error}</p>
      ) : impact.length ? (
        <ResumeImpactList resumes={impact} />
      ) : (
        <p className="text-muted-foreground">
          No resume changes. New records are not added to existing resumes.
        </p>
      )}
    </section>
  );
}

/** Edit every record of an unsaved Career update before one Save.
 * @param props Draft, saved workspace, and the existing editor for one record.
 * @returns A card per record with its changes, its editor on demand, and the affected resumes.
 * @example <CareerUpdateEditor draft={draft} document={document} language="en-US" disabled={false} onChange={change} onRemove={remove} editor={render} />
 */
export function CareerUpdateEditor({
  draft,
  document,
  language,
  disabled,
  error,
  onChange,
  onRemove,
  editor,
}: {
  draft: CareerDraft;
  document: CareerDocument;
  language: string;
  disabled: boolean;
  /** Why the last record could not be removed. */
  error: string;
  onChange: (parts: CareerUpdatePart[]) => void;
  onRemove: (scope: string) => void;
  /** Renders the usual editor of a record inside the updated workspace. */
  editor: (options: {
    part: CareerUpdatePart;
    document: CareerDocument;
    onChange: (values: unknown) => void;
  }) => ReactNode;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const parts = careerUpdateParts(draft.values);
  if (!parts)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          This update can’t be read. Export it from Settings › Data, then
          discard it.
        </AlertDescription>
      </Alert>
    );
  const baseline = careerUpdateParts(draft.baseline);
  const projected = projectCareerUpdate(document, parts);
  const changed = new Set(changedUpdateScopes(document, draft));
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {parts.length === 1 ? "1 record" : `${parts.length} records`} from your
        AI’s suggestions. One Save keeps all of them, and one Undo reverses it.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul aria-label="Records in this update" className="flex flex-col gap-3">
        {parts.map((part) => {
          const { scope, values } = part;
          const name = updatePartName(projected, scope, language);
          const missing =
            changed.has(scope) && readScope(document, scope) === undefined;
          const editing = open.has(scope);
          return (
            <li key={scope}>
              <Card size="sm" role="region" aria-label={name}>
                <CardHeader
                  variant="bar"
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <h4 className="min-w-0 flex-1 basis-48 text-sm font-medium wrap-anywhere">
                    {name}
                  </h4>
                  {scope.startsWith("new-") && (
                    <Badge variant="outline">New</Badge>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`Remove ${name} from update`}
                    onClick={() => onRemove(scope)}
                  >
                    Remove from update
                  </Button>
                </CardHeader>
                <CardContent className="flex min-w-0 flex-col gap-3">
                  {changed.has(scope) && (
                    <Alert variant="attention">
                      <AlertTitle>
                        {missing
                          ? "This record no longer exists"
                          : "This record changed after you prepared the update"}
                      </AlertTitle>
                      <AlertDescription>
                        {missing
                          ? "Remove it from the update to save the rest."
                          : "Compare the versions below, or remove it from the update."}
                      </AlertDescription>
                    </Alert>
                  )}
                  {!editing && (
                    <DraftChanges
                      draft={{
                        scope,
                        values,
                        baseline:
                          baseline?.find((item) => item.scope === scope)
                            ?.values ?? null,
                      }}
                      document={projected}
                      language={language}
                    />
                  )}
                  {!missing && (
                    <Collapsible
                      open={editing}
                      onOpenChange={(next) =>
                        setOpen((current) => {
                          const scopes = new Set(current);
                          if (next) scopes.add(scope);
                          else scopes.delete(scope);
                          return scopes;
                        })
                      }
                    >
                      <CollapsibleTrigger
                        render={
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${name}`}
                          />
                        }
                        className={disclosureTriggerClassName}
                      >
                        <DisclosureChevron />
                        <DisclosureLabel>
                          {editing ? "Show changes" : "Edit"}
                        </DisclosureLabel>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <DisclosureGuide>
                          {editor({
                            part,
                            document: projected,
                            onChange: (next) =>
                              onChange(
                                parts.map((item) =>
                                  item.scope === scope
                                    ? { scope, values: next }
                                    : item,
                                ),
                              ),
                          })}
                        </DisclosureGuide>
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
      <UpdateImpact document={document} values={draft.values} />
    </div>
  );
}
