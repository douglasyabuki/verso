"use client";

import { cn } from "cn";
import {
  Archive,
  Check,
  CircleAlert,
  Copy,
  FileX2,
  Pencil,
  PencilLine,
} from "lucide-react";
import {
  type ReactNode,
  useDeferredValue,
  useId,
  useMemo,
  useState,
} from "react";

import {
  CareerRichField,
  CareerTextField,
  contentLanguageName,
} from "@/components/career/career-fields";
import {
  ResumeImpactList,
  WordingValue,
} from "@/components/career/career-impact-review";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
import { Field, FieldLabel } from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  CareerProposalReview,
  CareerProposals,
} from "@/hooks/review/use-career-proposal";
import { reviewUpdateImpact } from "@/lib/career/career-impact";
import {
  bulkSelectable,
  type CareerReviewRow,
  needsAttention,
} from "@/lib/career/career-proposal-review";
import {
  type CareerChange,
  changeLanguages,
  planCareerUpdate,
} from "@/lib/career/career-update-proposal";
import { CAREER_TERMS, sectionFieldLabel } from "@/lib/career/terminology";
import type { RichText } from "@/lib/career/wording";
import type { CareerDocument } from "@/types-and-constants/career";
import {
  type CareerSection,
  CURRENTLY_WORKING_LABEL,
} from "@/types-and-constants/career";

const statuses = {
  duplicate: {
    label: "Possible duplicate",
    icon: Copy,
    variant: "attention",
  },
  stale: { label: "Changed since", icon: CircleAlert, variant: "attention" },
  editing: { label: "Has unsaved edits", icon: Pencil, variant: "attention" },
  archived: { label: "Archived", icon: Archive, variant: "outline" },
  missing: { label: "Not found", icon: FileX2, variant: "attention" },
  invalid: { label: "Invalid", icon: CircleAlert, variant: "destructive" },
} as const;

const sources: Record<CareerChange["source"], string> = {
  user: "Your answer",
  document: "A document you gave",
  existing: "Your saved details",
  wording: "Wording only",
};

type Detail = { label: string; value: RichText; language?: string };

/** List what an addition contains, one line per value and language.
 * @param change Suggested addition.
 * @param kind Section kind, when the section is saved.
 * @returns Labeled values; empty for a `set` change, which is compared instead.
 * @example additionDetails(change, "experience")
 */
function additionDetails(
  change: CareerChange,
  kind?: CareerSection["kind"],
): Detail[] {
  const texts = (
    label: string,
    values: Record<string, RichText> = {},
  ): Detail[] =>
    Object.entries(values).map(([language, value]) => ({
      label,
      value,
      language,
    }));
  if (change.op === "addSection") return texts("Heading", change.heading);
  if (change.op === "addItem")
    return change.item.type === "detail"
      ? texts(
          change.item.name || CAREER_TERMS[kind ?? "custom"].detail,
          change.item.wording,
        )
      : [
          { label: "Address", value: change.item.url },
          ...texts("Label", change.item.label),
        ];
  if (change.op !== "addEntry") return [];
  return [
    ...Object.entries(change.fields).flatMap(([key, value]) =>
      "wording" in value
        ? texts(sectionFieldLabel(key, kind), value.wording)
        : value.fact
          ? [{ label: sectionFieldLabel(key, kind), value: value.fact }]
          : [],
    ),
    ...(change.ongoing
      ? [{ label: CURRENTLY_WORKING_LABEL, value: "Yes" }]
      : []),
    ...(change.achievements ?? []).flatMap((item, index) =>
      texts(
        item.name || `${CAREER_TERMS[kind ?? "custom"].detail} ${index + 1}`,
        item.wording,
      ),
    ),
    ...(change.links ?? []).flatMap((item, index) => [
      { label: item.name || `Link ${index + 1}`, value: item.url },
      ...texts("Link label", item.label),
    ]),
  ];
}

function ValueBlock({
  label,
  value,
  language,
  className,
}: {
  label: string;
  value: RichText;
  language?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("flex min-w-0 flex-col gap-1 rounded-lg p-3", className)}
    >
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd lang={language} className="wrap-anywhere whitespace-pre-wrap">
        <WordingValue value={value} />
      </dd>
    </div>
  );
}

/** Show what one suggestion adds or replaces. */
function SuggestionValue({
  row,
  kind,
}: {
  row: CareerReviewRow;
  kind?: CareerSection["kind"];
}) {
  const { change, saved, original, proposed, status, language } = row;
  if (!change) return null;
  if (proposed !== undefined)
    return (
      <dl className="grid grid-cols-1 gap-2 @xl/proposal:grid-cols-2">
        {row.kind === "change" && (
          <ValueBlock
            label="Saved"
            value={saved ?? ""}
            language={language}
            className="bg-muted/50 text-muted-foreground"
          />
        )}
        <ValueBlock
          label="Suggested"
          value={proposed}
          language={language}
          className="border border-input"
        />
        {status === "stale" && (
          <ValueBlock
            label="What your AI read"
            value={original ?? ""}
            language={language}
            className="border border-dashed text-muted-foreground"
          />
        )}
      </dl>
    );
  const details = additionDetails(change, kind);
  const several = changeLanguages(change).length > 1;
  return details.length ? (
    <dl className="grid gap-x-4 gap-y-2 @xl/proposal:grid-cols-[minmax(8rem,auto)_1fr]">
      {details.map(({ label, value, language }, index) => (
        <div key={index} className="contents">
          <dt className="text-muted-foreground">
            {label}
            {several && language && ` · ${language}`}
          </dt>
          <dd
            lang={language}
            className="min-w-0 wrap-anywhere whitespace-pre-wrap"
          >
            <WordingValue value={value} />
          </dd>
        </div>
      ))}
    </dl>
  ) : null;
}

function StatusBadge({ row }: { row: CareerReviewRow }) {
  if (row.progress === "update")
    return (
      <Badge variant="secondary" layout="wrap">
        <PencilLine aria-hidden="true" data-icon="inline-start" />
        In your unsaved update
      </Badge>
    );
  if (row.progress === "saved")
    return (
      <Badge variant="success">
        <Check aria-hidden="true" data-icon="inline-start" />
        Saved
      </Badge>
    );
  if (row.progress === "skipped")
    return <Badge variant="outline">Skipped</Badge>;
  if (row.status === "ready" || row.status === "saved") return null;
  const { label, icon: Icon, variant } = statuses[row.status];
  return (
    <Badge variant={variant} layout="wrap">
      <Icon aria-hidden="true" data-icon="inline-start" />
      {label}
    </Badge>
  );
}

/** Edit the suggested text before it goes into the update. */
function TextEdit({
  row,
  onChange,
  onDone,
}: {
  row: CareerReviewRow;
  onChange: (text?: RichText) => void;
  onDone: () => void;
}) {
  const { text = "", rich, edited, language, label } = row;
  const tag =
    language ??
    (row.change ? changeLanguages(row.change)[0] : undefined) ??
    "en-US";
  return (
    <div className="flex flex-col gap-3">
      {rich ? (
        <CareerRichField
          label={label}
          language={tag}
          value={text}
          onChange={onChange}
        />
      ) : (
        <CareerTextField
          label={label}
          value={typeof text === "string" ? text : ""}
          onChange={onChange}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onDone}>
          Done
        </Button>
        {edited && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange();
              onDone();
            }}
          >
            Use your AI’s text
          </Button>
        )}
      </div>
    </div>
  );
}

/** Show one suggestion with the choices its state allows. */
function SuggestionCard({
  row,
  kind,
  busy,
  proposalId,
  proposals,
  onOpen,
}: {
  row: CareerReviewRow;
  kind?: CareerSection["kind"];
  busy: boolean;
  proposalId: string;
  proposals: CareerProposals;
  onOpen: (destination: string) => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const { change, progress, status, usable, selected, destination } = row;
  const open = progress === "new";
  const similar =
    row.similar?.id && status === "duplicate"
      ? (destination ?? `entry/${row.similar.id}`)
      : undefined;
  const opens =
    similar ??
    (["editing", "archived"].includes(status) || progress === "saved"
      ? destination
      : undefined);
  const name = row.entry
    ? `${row.entry} · ${row.label}`
    : change?.op === "addLanguage"
      ? contentLanguageName(row.label)
      : row.label;
  const title = (
    <>
      {name}
      {row.language && (
        <span className="font-normal text-muted-foreground">
          {" "}
          · {contentLanguageName(row.language)}
        </span>
      )}
    </>
  );
  return (
    <Card
      size="sm"
      role="region"
      aria-labelledby={`${id}-title`}
      className={cn(
        "@container/proposal shrink-0",
        selected && open && "ring-primary",
      )}
    >
      <CardHeader
        variant="bar"
        className={cn(
          "flex items-start gap-3",
          selected && open && "bg-accent",
        )}
      >
        {open && status === "ready" && (
          <Checkbox
            id={`${id}-select`}
            className="mt-0.5"
            aria-labelledby={`${id}-title`}
            aria-describedby={row.waitsFor ? `${id}-waits` : undefined}
            disabled={busy || !usable}
            checked={selected}
            onCheckedChange={(checked) =>
              checked
                ? proposals.select(proposalId, [row.id])
                : proposals.deselect(proposalId, [row.id])
            }
          />
        )}
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <h4
            id={`${id}-title`}
            className="min-w-0 flex-1 basis-48 text-sm leading-snug font-medium wrap-anywhere"
          >
            {open && status === "ready" ? (
              <label htmlFor={`${id}-select`} className="block">
                {title}
              </label>
            ) : (
              title
            )}
          </h4>
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {change && (
              <Badge variant="outline">
                {row.kind === "addition" ? "Addition" : "Change"}
              </Badge>
            )}
            {row.shared && change?.op !== "attachCertification" && (
              <Badge variant="outline">Used in every language</Badge>
            )}
            {row.edited && open && <Badge variant="outline">Edited</Badge>}
            <StatusBadge row={row} />
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3">
        {row.message && progress !== "update" && (
          <p className="wrap-anywhere">{row.message}</p>
        )}
        {open && row.waitsFor && (
          <p id={`${id}-waits`} className="wrap-anywhere">
            Needs another suggestion first: {row.waitsFor}.
          </p>
        )}
        {editing && open ? (
          <TextEdit
            row={row}
            onChange={(text) => proposals.edit(proposalId, row.id, text)}
            onDone={() => setEditing(false)}
          />
        ) : (
          <SuggestionValue row={row} kind={kind} />
        )}
        {change && (
          <p className="wrap-anywhere text-muted-foreground">
            {change.reason && (
              <>
                <span className="font-medium">Why</span> · {change.reason}
                <br />
              </>
            )}
            <span className="font-medium">Source</span> ·{" "}
            {sources[change.source]}
          </p>
        )}
        {(open || progress === "skipped" || opens) && (
          <div className="flex flex-wrap gap-2">
            {open && status === "duplicate" && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => proposals.accept(proposalId, row)}
              >
                Add anyway
              </Button>
            )}
            {open && status === "stale" && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => proposals.accept(proposalId, row)}
              >
                Replace the saved value
              </Button>
            )}
            {opens && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => onOpen(opens)}
              >
                {similar ? "Open the existing one" : "Open record"}
              </Button>
            )}
            {open && row.text !== undefined && !editing && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                <Pencil aria-hidden="true" data-icon="inline-start" />
                Edit text
              </Button>
            )}
            {open && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Skip ${name}`}
                onClick={() => proposals.skip(proposalId, row.id)}
              >
                Skip
              </Button>
            )}
            {progress === "skipped" && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                aria-label={`Undo skip of ${name}`}
                onClick={() => proposals.restore(proposalId, row.id)}
              >
                Undo skip
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

type View = "open" | "additions" | "changes" | "attention" | "notes" | "done";

const views: Record<View, string> = {
  open: "To review",
  additions: "Additions",
  changes: "Changes",
  attention: "Needs attention",
  notes: "Questions and notes",
  done: "Saved and skipped",
};

/** Read what the AI asked, recommended, or suspects to be duplicated. */
function ProposalNotes({
  review: { proposal, ids },
  document,
  onOpen,
}: {
  review: CareerProposalReview;
  document: CareerDocument;
  onOpen: (destination: string) => void;
}) {
  /** Find the saved record a note is about. */
  const record = (ref: { id: string } | { key: string }) => {
    const id = "id" in ref ? ref.id : ids.get(ref.key);
    for (const section of document.sections) {
      if (section.id === id)
        return { name: section.name, destination: `list/${section.id}` };
      const entry = section.entries.find(
        (entry) =>
          entry.id === id ||
          [...entry.fields, ...entry.achievements, ...entry.links].some(
            (item) => item.id === id,
          ),
      );
      if (entry)
        return {
          name: entry.name || "Untitled entry",
          destination: `entry/${entry.id}`,
        };
    }
    if (
      id &&
      [...document.profile.fields, ...document.profile.links].some(
        (item) => item.id === id,
      )
    )
      return { name: "Profile", destination: "profile" };
    if (id === document.summary.id)
      return { name: "Summary", destination: "summary" };
  };
  const groups = [
    {
      title: "Questions",
      help: "Answer them in your AI, then add its corrected suggestions.",
      notes: proposal.questions.map(({ text, about }) => ({
        text,
        records: about ? [about] : [],
      })),
    },
    {
      title: "Possible duplicates in your Career details",
      help: "Verso never merges records. Open them to decide.",
      notes: proposal.duplicates,
    },
    {
      title: "Recommendations",
      help: "Archiving, deleting, moving, and reordering are yours to do.",
      notes: proposal.recommendations.map(({ text, about }) => ({
        text,
        records: about ? [about] : [],
      })),
    },
  ].filter(({ notes }) => notes.length);
  return groups.map(({ title, help, notes }) => (
    <section key={title} aria-label={title} className="flex flex-col gap-2">
      <h3 className="font-medium">{title}</h3>
      <p className="text-muted-foreground">{help}</p>
      <ul className="flex flex-col gap-2">
        {notes.map(({ text, records }, index) => (
          <li
            key={index}
            className="flex flex-col items-start gap-2 rounded-lg border p-3"
          >
            <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
            {records.map((ref, position) => {
              const found = record(ref);
              return (
                found && (
                  <Button
                    key={position}
                    size="xs"
                    variant="outline"
                    className="h-auto max-w-full whitespace-normal"
                    onClick={() => onOpen(found.destination)}
                  >
                    Open {found.name}
                  </Button>
                )
              );
            })}
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** Say which resumes the selected suggestions would change. */
function SelectionImpact({
  review,
  document,
}: {
  review: CareerProposalReview;
  document: CareerDocument;
}) {
  // Comparing every resume is slower than ticking a checkbox.
  const { rows, ids, proposal } = useDeferredValue(review);
  const impact = useMemo(() => {
    const selected = new Set(
      rows.filter((row) => row.selected).map(({ id }) => id),
    );
    if (!selected.size) return null;
    const plan = planCareerUpdate(rows, selected, document, ids, proposal);
    return typeof plan === "string"
      ? { error: plan }
      : reviewUpdateImpact(document, plan.parts);
  }, [rows, ids, proposal, document]);
  if (!impact) return null;
  if ("error" in impact)
    return (
      <Alert variant="attention">
        <AlertDescription>
          These suggestions can’t be saved together. {impact.error}
        </AlertDescription>
      </Alert>
    );
  if (!impact.length)
    return (
      <p className="text-muted-foreground">
        Your selection doesn’t change any resume.
      </p>
    );
  return (
    <Collapsible>
      <CollapsibleTrigger
        render={<Button size="sm" variant="ghost" />}
        className={disclosureTriggerClassName}
      >
        <DisclosureChevron />
        <DisclosureLabel>
          Your selection changes {plural(impact.length, "resume")}
        </DisclosureLabel>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <DisclosureGuide>
          <ResumeImpactList resumes={impact} />
        </DisclosureGuide>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Review one proposal, select suggestions, and see which resumes they change.
 * Nothing here changes saved details.
 * @param props Compared proposal, saved workspace, the review actions, and navigation to a record.
 * @returns Suggestions grouped by section, with filters for their state and language.
 * @example <CareerProposalReviewPanel review={review} proposals={proposals} document={document} busy={false} notice="" onOpen={open} />
 */
export function CareerProposalReviewPanel({
  review,
  proposals,
  document,
  busy,
  notice,
  onOpen,
  children,
}: {
  review: CareerProposalReview;
  proposals: CareerProposals;
  document: CareerDocument;
  busy: boolean;
  /** Why the last attempt to prepare an update stopped. */
  notice: string;
  onOpen: (destination: string) => void;
  /** Notices about this proposal as a whole. */
  children?: ReactNode;
}) {
  const id = useId();
  const [picked, setPicked] = useState<View>("open");
  const [language, setLanguage] = useState("");
  const { work, proposal, rows, counts } = review;
  const notes =
    proposal.questions.length +
    proposal.duplicates.length +
    proposal.recommendations.length;
  const byView: Record<Exclude<View, "notes">, CareerReviewRow[]> = {
    open: rows.filter(({ progress }) => progress === "new"),
    additions: rows.filter(
      ({ progress, kind }) => progress === "new" && kind === "addition",
    ),
    changes: rows.filter(
      ({ progress, kind }) => progress === "new" && kind === "change",
    ),
    attention: rows.filter(needsAttention),
    done: rows.filter(({ progress }) => progress !== "new"),
  };
  const size = (view: View) => (view === "notes" ? notes : byView[view].length);
  const available = (Object.keys(views) as View[]).filter(
    (view) => view === "open" || size(view) > 0,
  );
  const view = available.includes(picked) ? picked : "open";
  const languages = [
    ...new Set(
      rows.flatMap(({ change }) => (change ? changeLanguages(change) : [])),
    ),
  ].sort();
  const shown =
    view === "notes"
      ? []
      : byView[view].filter(
          ({ change }) =>
            !language || (change && changeLanguages(change).includes(language)),
        );
  const groups = new Map<string, CareerReviewRow[]>();
  for (const row of shown)
    groups.set(row.section, [...(groups.get(row.section) ?? []), row]);
  const bulk = bulkSelectable(shown);
  const allSelected =
    bulk.length > 0 &&
    bulk.every((item) => rows.find((row) => row.id === item)?.selected);
  const kinds = new Map(
    document.sections.map((section) => [
      section.name || section.kind,
      section.kind,
    ]),
  );
  const summary = [
    counts.additions && plural(counts.additions, "addition"),
    counts.changes && plural(counts.changes, "change"),
    counts.attention &&
      `${counts.attention} ${counts.attention === 1 ? "needs" : "need"} attention`,
    proposal.questions.length && plural(proposal.questions.length, "question"),
  ].filter(Boolean);
  return (
    <>
      {notice && (
        <Alert variant="attention">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {!proposals.stored && (
        <Alert variant="attention">
          <AlertTitle>Your progress is only in this tab</AlertTitle>
          <AlertDescription>
            This browser could not store it. Reloading or closing the tab loses
            these suggestions and your choices.
          </AlertDescription>
        </Alert>
      )}
      {children}
      <p role="status">
        {summary.length ? `${summary.join(", ")}.` : "Nothing left to review."}
        {counts.selected > 0 && ` ${counts.selected} selected.`}
      </p>
      {proposal.unreadable > 0 && (
        <p className="text-muted-foreground">
          {plural(proposal.unreadable, "note")} from your AI could not be read.
        </p>
      )}
      <SelectionImpact review={review} document={document} />
      <Tabs
        value={view}
        onValueChange={(value) => setPicked(value as View)}
        className="min-w-0 gap-4"
      >
        <div className="-mx-5 shrink-0 overflow-x-auto px-5 pb-1.5">
          <TabsList variant="line" aria-label="Filter suggestions">
            {available.map((item) => (
              <TabsTrigger key={item} value={item}>
                {views[item]}
                <span className="text-xs font-normal text-muted-foreground tabular-nums">
                  {size(item)}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value={view} className="flex min-w-0 flex-col gap-5">
          {view === "notes" ? (
            <ProposalNotes
              review={review}
              document={document}
              onOpen={onOpen}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                {bulk.length > 0 && (
                  <Field orientation="horizontal" className="w-auto">
                    <Checkbox
                      id={`${id}-all`}
                      disabled={busy}
                      checked={allSelected}
                      aria-describedby={`${id}-all-help`}
                      onCheckedChange={(checked) =>
                        checked
                          ? proposals.select(work.id, bulk)
                          : proposals.deselect(work.id, bulk)
                      }
                    />
                    <FieldLabel htmlFor={`${id}-all`}>
                      Select all ready ({bulk.length})
                    </FieldLabel>
                  </Field>
                )}
                {languages.length > 1 && (
                  <Field orientation="horizontal" className="ms-auto w-auto">
                    <FieldLabel htmlFor={`${id}-language`}>Language</FieldLabel>
                    <NativeSelect
                      id={`${id}-language`}
                      value={language}
                      onChange={(event) => setLanguage(event.target.value)}
                    >
                      <NativeSelectOption value="">All</NativeSelectOption>
                      {languages.map((tag) => (
                        <NativeSelectOption key={tag} value={tag}>
                          {contentLanguageName(tag)}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                )}
              </div>
              {bulk.length > 0 && (
                <p id={`${id}-all-help`} className="text-muted-foreground">
                  Possible duplicates and changes to facts used in every
                  language need their own choice.
                </p>
              )}
              {[...groups].map(([section, items], index) => (
                <div
                  key={section}
                  role="group"
                  aria-labelledby={`${id}-group-${index}`}
                  className="flex flex-col gap-3"
                >
                  <h3
                    id={`${id}-group-${index}`}
                    className="font-medium wrap-anywhere"
                  >
                    {section}
                  </h3>
                  {items.map((row) => (
                    <SuggestionCard
                      key={row.id}
                      row={row}
                      kind={kinds.get(section)}
                      busy={busy}
                      proposalId={work.id}
                      proposals={proposals}
                      onOpen={onOpen}
                    />
                  ))}
                </div>
              ))}
              {!shown.length && (
                <p className="text-muted-foreground">
                  No suggestions to show here.
                </p>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}
