"use client";

import { useId } from "react";

import { careerEntryLabel } from "@/components/career/career-entry-list";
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
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  CAREER_GOALS,
  type CareerDetailsExport,
  type CareerGoal,
  type CareerShareSelection,
} from "@/lib/career/career-share";
import { fileSize } from "@/lib/file-size";
import type {
  CareerDocument,
  CareerSection,
} from "@/types-and-constants/career";

const goalDescriptions: Record<CareerGoal, string> = {
  add: "Your AI interviews you, or reads a resume or notes you give it.",
  improve: "Clearer wording, corrections you confirm, gaps, and duplicates.",
  translate: "The same records in your other content languages.",
};

const without = (items: string[], removed: string[]) =>
  items.filter((item) => !removed.includes(item));
const withAll = (items: string[], added: string[]) => [
  ...new Set([...items, ...added]),
];

/** Label one sharing choice, with an optional explanation. */
function ShareOption({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal">
      <Checkbox
        id={id}
        checked={checked}
        aria-describedby={description ? `${id}-description` : undefined}
        onCheckedChange={(value) => onChange(value === true)}
      />
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {description && (
          <FieldDescription id={`${id}-description`}>
            {description}
          </FieldDescription>
        )}
      </FieldContent>
    </Field>
  );
}

/** Choose one section and the entries inside it. */
function SectionOption({
  section,
  language,
  selection,
  onChange,
}: {
  section: CareerSection;
  language: string;
  selection: CareerShareSelection;
  onChange: (change: Partial<CareerShareSelection>) => void;
}) {
  const id = useId();
  const name = section.name || section.kind;
  const entries = section.entries.filter(
    ({ archived }) => !archived || selection.archived,
  );
  const ids = entries.map((entry) => entry.id);
  const shared = ids.filter((entry) => selection.entryIds.includes(entry));
  const included = selection.sectionIds.includes(section.id);
  const toggle = (checked: boolean) =>
    onChange({
      sectionIds: checked
        ? withAll(selection.sectionIds, [section.id])
        : without(selection.sectionIds, [section.id]),
      entryIds: checked
        ? withAll(selection.entryIds, ids)
        : without(selection.entryIds, ids),
    });
  return (
    <li>
      <Collapsible>
        <div className="flex items-center gap-3">
          <Checkbox
            id={id}
            checked={included && shared.length === ids.length}
            indeterminate={included && shared.length < ids.length}
            onCheckedChange={(value) => toggle(value === true)}
          />
          <label htmlFor={id} className="min-w-0 flex-1 wrap-anywhere">
            {name}
            {section.archived && " (archived)"}
            <span className="text-muted-foreground">
              {" "}
              · {shared.length} of {ids.length}{" "}
              {ids.length === 1 ? "entry" : "entries"}
            </span>
          </label>
          {ids.length > 0 && (
            <CollapsibleTrigger
              render={
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Choose entries in ${name}`}
                />
              }
              className={disclosureTriggerClassName}
            >
              <DisclosureChevron />
              <DisclosureLabel>Choose entries</DisclosureLabel>
            </CollapsibleTrigger>
          )}
        </div>
        <CollapsibleContent>
          <DisclosureGuide className="flex flex-col gap-2 pb-2">
            {entries.map((entry) => (
              <ShareOption
                key={entry.id}
                label={`${careerEntryLabel(entry, language)}${entry.archived ? " (archived)" : ""}`}
                checked={selection.entryIds.includes(entry.id)}
                onChange={(checked) =>
                  onChange(
                    checked
                      ? {
                          sectionIds: withAll(selection.sectionIds, [
                            section.id,
                          ]),
                          entryIds: withAll(selection.entryIds, [entry.id]),
                        }
                      : { entryIds: without(selection.entryIds, [entry.id]) },
                  )
                }
              />
            ))}
          </DisclosureGuide>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/** Choose what the AI should do and which Career details it receives.
 * @param props Saved workspace, the current choice, and the exact details it produces.
 * @returns Goal and record choices with the JSON that will be handed over.
 * @example <CareerSharePanel document={document} language="en-US" sharing selection={selection} details={details} onSharing={set} onChange={merge} />
 */
export function CareerSharePanel({
  document,
  language,
  sharing,
  selection,
  details,
  onSharing,
  onChange,
}: {
  document: CareerDocument;
  language: string;
  /** False when the AI receives no saved details. */
  sharing: boolean;
  selection: CareerShareSelection;
  /** Null when nothing is shared. */
  details: CareerDetailsExport | null;
  onSharing: (sharing: boolean) => void;
  onChange: (change: Partial<CareerShareSelection>) => void;
}) {
  const id = useId();
  const json = details ? JSON.stringify(details, null, 2) : "";
  const sections = document.sections.filter(
    ({ archived }) => !archived || selection.archived,
  );
  const showArchived = (archived: boolean) => {
    const hidden = document.sections.flatMap((section) => [
      ...(section.archived ? [section.id] : []),
      ...section.entries
        .filter((entry) => entry.archived || section.archived)
        .map((entry) => entry.id),
    ]);
    const change = archived ? withAll : without;
    onChange({
      archived,
      sectionIds: change(
        selection.sectionIds,
        hidden.filter((item) => document.sections.some((s) => s.id === item)),
      ),
      entryIds: change(
        selection.entryIds,
        hidden.filter((item) => !document.sections.some((s) => s.id === item)),
      ),
    });
  };
  return (
    <FieldGroup className="gap-6">
      <FieldSet className="gap-3">
        <FieldLegend variant="label">What do you want to do?</FieldLegend>
        <FieldGroup data-slot="checkbox-group" className="gap-3">
          {(Object.keys(CAREER_GOALS) as CareerGoal[]).map((goal) => (
            <ShareOption
              key={goal}
              label={CAREER_GOALS[goal]}
              description={goalDescriptions[goal]}
              checked={selection.goals.includes(goal)}
              onChange={(checked) =>
                onChange({
                  goals: checked
                    ? [...selection.goals, goal]
                    : selection.goals.filter((item) => item !== goal),
                })
              }
            />
          ))}
        </FieldGroup>
      </FieldSet>
      <FieldSet className="gap-3">
        <FieldLegend variant="label" id={`${id}-sharing`}>
          What does your AI receive?
        </FieldLegend>
        <RadioGroup
          aria-labelledby={`${id}-sharing`}
          value={sharing ? "details" : "nothing"}
          onValueChange={(value: string) => onSharing(value === "details")}
        >
          <Field orientation="horizontal">
            <RadioGroupItem id={`${id}-details`} value="details" />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-details`}>
                Career details I choose
              </FieldLabel>
              <FieldDescription>
                Needed to correct or translate what you already have.
              </FieldDescription>
            </FieldContent>
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem id={`${id}-nothing`} value="nothing" />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-nothing`}>Nothing I saved</FieldLabel>
              <FieldDescription>
                Your AI can only add records. It learns your content languages,
                and Verso checks for duplicates later.
              </FieldDescription>
            </FieldContent>
          </Field>
        </RadioGroup>
      </FieldSet>
      {sharing && (
        <FieldSet className="gap-3">
          <FieldLegend variant="label">Details to share</FieldLegend>
          <ShareOption
            label="Contact details"
            description="Your name, email, phone, location, and profile links. Without them, your AI only learns which ones are filled in."
            checked={selection.contact}
            onChange={(contact) => onChange({ contact })}
          />
          <ShareOption
            label="Summary"
            checked={selection.summary}
            onChange={(summary) => onChange({ summary })}
          />
          <ShareOption
            label="Include archived records"
            checked={selection.archived}
            onChange={showArchived}
          />
          <ul
            aria-label="Sections to share"
            className="flex flex-col gap-2 rounded-xl border p-3"
          >
            {sections.map((section) => (
              <SectionOption
                key={section.id}
                section={section}
                language={language}
                selection={selection}
                onChange={onChange}
              />
            ))}
            {!sections.length && (
              <li className="text-muted-foreground">No sections yet.</li>
            )}
          </ul>
        </FieldSet>
      )}
      {details && (
        <Collapsible>
          <CollapsibleTrigger
            render={<Button size="sm" variant="ghost" />}
            className={disclosureTriggerClassName}
          >
            <DisclosureChevron />
            <DisclosureLabel>
              See exactly what is shared (
              {fileSize(new TextEncoder().encode(json).byteLength)})
            </DisclosureLabel>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <DisclosureGuide>
              <pre
                tabIndex={0}
                role="region"
                aria-label="Shared Career details"
                className="app-scrollbar max-h-72 overflow-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs"
              >
                {json}
              </pre>
            </DisclosureGuide>
          </CollapsibleContent>
        </Collapsible>
      )}
    </FieldGroup>
  );
}
