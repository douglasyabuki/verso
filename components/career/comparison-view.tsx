"use client";

import { cn } from "cn";
import { Check, FileText, Library, Minus, Pencil } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ComparisonReading } from "@/components/career/pdf-comparison";
import { CareerSectionIcon } from "@/components/content/career-section-icon";
import { AnimatedListItem } from "@/components/ui/animated-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useListEntrance } from "@/hooks/use-list-entrance";
import {
  compareWording,
  type ComparisonChange,
  type ComparisonFilters,
  type ComparisonGroup,
  type ComparisonRow,
  filterResumeComparison,
} from "@/lib/career/resume-comparison";
import { focusAndReveal } from "@/lib/scroll";
import type { CareerResume } from "@/types-and-constants/career";

/** One selectable side of a comparison: a saved resume or a private version. */
export type ComparisonSide = {
  id: string;
  /** Name shown in selectors and on each card. */
  label: string;
  /** Content language of the compared text. */
  language: string;
  color?: CareerResume["color"];
};

type ComparisonPair = readonly [ComparisonSide, ComparisonSide];

const sides = ["Left", "Right"] as const;
const initialFilters: ComparisonFilters = {
  show: "content",
  section: "all",
  change: "all",
};

function comparisonPositions(
  ids: readonly (string | undefined)[],
  previous?: ComparisonReading["positions"],
): ComparisonReading["positions"] {
  const positions = new Map(previous);
  for (const id of ids)
    if (id && !positions.has(id)) positions.set(id, { current: { page: 1 } });
  return positions;
}

const showOptions: { value: ComparisonFilters["show"]; label: string }[] = [
  { value: "content", label: "Content differences" },
  { value: "all", label: "All rows" },
];
const changeOptions: { value: ComparisonFilters["change"]; label: string }[] = [
  { value: "all", label: "All change types" },
  { value: "wording", label: "Wording" },
  { value: "inclusion", label: "Inclusion" },
  { value: "order", label: "Order" },
  { value: "source", label: "Wording source" },
];
const changeLabels: Record<ComparisonChange, string> = {
  wording: "Wording changed",
  inclusion: "Inclusion changed",
  order: "Order changed",
  source: "Wording source changed",
};

function SideIdentity({
  side,
  option = false,
}: {
  side: ComparisonSide;
  option?: boolean;
}) {
  return (
    <>
      <FileText
        aria-hidden="true"
        className={cn(
          "text-(--resume-color)",
          option && "text-(--resume-color)!",
        )}
        data-resume-color={side.color ?? "indigo"}
      />
      <span className="min-w-0 truncate" title={side.label}>
        {side.label}
      </span>
    </>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: T;
  items: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={value}
        items={items}
        onValueChange={(next) => next !== null && onChange(next)}
      >
        <SelectTrigger id={id} className="w-full min-w-0">
          <SelectValue className="min-w-0">
            <span className="truncate">
              {items.find((item) => item.value === value)?.label}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

function ComparisonCard({
  row,
  pair,
  nested = false,
}: {
  row: ComparisonRow;
  pair: ComparisonPair;
  nested?: boolean;
}) {
  const id = useId();
  const wordingChanged = row.changes.includes("wording");
  const segments =
    row.kind === "wording" &&
    wordingChanged &&
    pair[0].language === pair[1].language
      ? compareWording(
          [row.cells[0].value, row.cells[1].value],
          pair[0].language,
        )
      : undefined;
  const showInclusion =
    row.changes.includes("inclusion") ||
    row.cells.every((cell) => cell.included === false);
  const markClassName =
    "bg-background text-foreground underline decoration-muted-foreground underline-offset-2";
  return (
    <AnimatedListItem itemId={row.id} data-list-id={row.id} surface="plain">
      <Card size="sm" role="group" aria-labelledby={id}>
        <CardHeader>
          <CardTitle
            id={id}
            className="wrap-anywhere"
            role="heading"
            aria-level={nested ? 4 : 3}
          >
            {row.label}
          </CardTitle>
          {row.changes.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {row.changes.map((change) => changeLabels[change]).join(" · ")}
            </p>
          )}
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 @lg/comparison:grid-cols-2">
          {pair.map((item, side) => (
            <div
              key={item.id}
              className="flex min-w-0 flex-col gap-2 rounded-lg border border-s-2 border-border [border-inline-start-color:var(--resume-color)] bg-muted/50 p-3"
              data-resume-color={item.color ?? "indigo"}
            >
              <div className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1">
                <p className="min-w-0 text-xs font-medium wrap-anywhere text-muted-foreground">
                  {sides[side]} · {item.label}
                </p>
                {showInclusion && (
                  <Badge
                    variant={row.cells[side].included ? "secondary" : "outline"}
                  >
                    {row.cells[side].included ? (
                      <Check aria-hidden="true" data-icon="inline-start" />
                    ) : (
                      <Minus aria-hidden="true" data-icon="inline-start" />
                    )}
                    {row.cells[side].included ? "Included" : "Excluded"}
                  </Badge>
                )}
                {row.kind === "wording" && row.changes.includes("source") && (
                  <Badge variant="outline">
                    {row.cells[side].source === "custom" ? (
                      <Pencil aria-hidden="true" data-icon="inline-start" />
                    ) : (
                      <Library aria-hidden="true" data-icon="inline-start" />
                    )}
                    {row.cells[side].source === "custom"
                      ? "Custom wording"
                      : "Career wording"}
                  </Badge>
                )}
              </div>
              {row.kind === "order" ? (
                row.cells[side].items.length > 0 ? (
                  <ol
                    lang={item.language}
                    className={cn(
                      "list-decimal ps-5 text-base wrap-anywhere",
                      row.changes.includes("order") && "font-medium",
                    )}
                  >
                    {row.cells[side].items.map(({ id, label }) => (
                      <li key={id}>{label}</li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted-foreground">No items</p>
                )
              ) : row.cells[side].value ? (
                <p
                  lang={item.language}
                  className="text-base wrap-anywhere whitespace-pre-wrap"
                >
                  {segments ? (
                    segments[side].map(({ text, changed }, index) =>
                      changed ? (
                        <mark key={index} className={markClassName}>
                          {text}
                        </mark>
                      ) : (
                        text
                      ),
                    )
                  ) : wordingChanged ? (
                    <mark className={markClassName}>
                      {row.cells[side].value}
                    </mark>
                  ) : (
                    row.cells[side].value
                  )}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {row.kind === "wording"
                    ? "No saved wording"
                    : "No saved value"}
                </p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </AnimatedListItem>
  );
}

function ComparisonGroupContent({
  group,
  pair,
}: {
  group: ComparisonGroup;
  pair: ComparisonPair;
}) {
  const list = useRef<HTMLDivElement>(null);
  useListEntrance({
    getElements: () =>
      Array.from(
        list.current?.querySelectorAll<HTMLElement>("[data-list-id]") ?? [],
      ),
    contextKey: group.id,
    stagger: "responsive",
  });

  return (
    <DisclosureGuide ref={list} className="flex flex-col gap-3">
      {group.rows.map((row) => (
        <ComparisonCard key={row.id} row={row} pair={pair} />
      ))}
      {group.entries.map((entry) => (
        <section key={entry.id} className="flex min-w-0 flex-col gap-3">
          <h3 className="text-sm font-medium wrap-anywhere">{entry.label}</h3>
          {entry.rows.map((row) => (
            <ComparisonCard key={row.id} row={row} pair={pair} nested />
          ))}
        </section>
      ))}
    </DisclosureGuide>
  );
}

/** Own the state a comparison keeps while its sides, tab, or width change.
 * Reading positions follow their side through swaps, tabs, and later visits.
 * @param leftId Left side, when one is available.
 * @param rightId Right side, when one is available.
 * @returns Container ref, active tab, layout width class, and PDF reading state.
 * @example const comparison = useComparison(left?.id, right?.id)
 */
export function useComparison(leftId?: string, rightId?: string) {
  const container = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<"content" | "pdfs">("content");
  const [wide, setWide] = useState(false);
  const [readingPair, setReadingPair] = useState([leftId, rightId] as const);
  const [reading, setReading] = useState<ComparisonReading>(() => ({
    zoom: "fit-width",
    mobileId: leftId ?? "",
    positions: comparisonPositions([leftId, rightId]),
  }));
  if (readingPair[0] !== leftId || readingPair[1] !== rightId) {
    const replacement = reading.mobileId === readingPair[1] ? rightId : leftId;
    setReadingPair([leftId, rightId]);
    setReading({
      ...reading,
      positions: comparisonPositions([leftId, rightId], reading.positions),
      mobileId: [leftId, rightId].includes(reading.mobileId)
        ? reading.mobileId
        : (replacement ?? leftId ?? ""),
    });
  }

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => {
      const rem = Number.parseFloat(
        getComputedStyle(root.ownerDocument.documentElement).fontSize,
      );
      setWide(entry.contentRect.width >= 56 * rem);
    });
    const rem = Number.parseFloat(
      getComputedStyle(root.ownerDocument.documentElement).fontSize,
    );
    setWide(root.clientWidth >= 56 * rem);
    observer.observe(root);
    return () => observer.disconnect();
  }, [leftId, rightId]);
  return { container, tab, setTab, wide, reading, setReading };
}

/** Select two sides and compare their content or PDFs.
 * @param props Shared state, selectable sides, matched groups, and the PDFs view. `unavailable` replaces rows that cannot be shown yet.
 * @returns Selectors with Content and PDFs tabs.
 * @example <ComparisonView noun="version" comparison={comparison} items={sides} pair={pair} groups={groups} pdfs={pdfs} onPair={setPair} />
 */
export function ComparisonView({
  noun,
  description,
  comparison: { container, tab, setTab },
  items: available,
  pair,
  onPair,
  groups,
  unavailable,
  pdfs,
}: {
  noun: "resume" | "version";
  description: string;
  comparison: {
    container: RefObject<HTMLDivElement | null>;
    tab: "content" | "pdfs";
    setTab: (tab: "content" | "pdfs") => void;
  };
  items: ComparisonSide[];
  pair: ComparisonPair;
  onPair: (pair: [string, string]) => void;
  groups: ComparisonGroup[];
  unavailable?: ReactNode;
  pdfs: ReactNode;
}) {
  const id = useId();
  const pdfTab = useRef<HTMLButtonElement>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const section = groups.some((group) => group.id === filters.section)
    ? filters.section
    : "all";
  const results = useMemo(
    () => filterResumeComparison(groups, { ...filters, section }),
    [filters, groups, section],
  );
  const [left, right] = pair;
  const items = available.map(({ id, label }) => ({ value: id, label }));
  const noDifferences =
    filters.show === "content" && results.contentDifferences === 0;
  return (
    <Tabs
      ref={container}
      value={tab}
      onValueChange={(value) => {
        if (value === "content" || value === "pdfs") setTab(value);
      }}
      className="@container/comparison min-w-0 gap-4"
    >
      <FieldGroup className="grid grid-cols-1 gap-4 @lg/comparison:grid-cols-2">
        {pair.map((item, side) => (
          <Field key={side} className="min-w-0">
            <FieldLabel htmlFor={`${id}-side-${side}`}>
              {sides[side]} {noun}
            </FieldLabel>
            <Select
              value={item.id}
              items={items}
              onValueChange={(next) => {
                if (next === null) return;
                if (next === pair[1 - side].id) onPair([right.id, left.id]);
                else onPair(side === 0 ? [next, right.id] : [left.id, next]);
              }}
            >
              <SelectTrigger
                id={`${id}-side-${side}`}
                className="w-full min-w-0"
              >
                <SelectValue className="min-w-0">
                  <SideIdentity side={item} />
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {available.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      <SideIdentity side={option} option />
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        ))}
      </FieldGroup>
      <TabsList
        variant="line"
        aria-label={`${noun === "resume" ? "Resume" : "Version"} comparison view`}
      >
        <TabsTrigger value="content">Content</TabsTrigger>
        <TabsTrigger ref={pdfTab} value="pdfs">
          PDFs
        </TabsTrigger>
      </TabsList>
      <TabsContent value="content" className="flex min-w-0 flex-col gap-4">
        <p className="text-sm text-muted-foreground">{description}</p>
        <FieldGroup className="grid grid-cols-1 gap-4 @md/comparison:grid-cols-2 @xl/comparison:grid-cols-3">
          <FilterSelect
            label="Show"
            value={filters.show}
            items={showOptions}
            onChange={(show) => setFilters((current) => ({ ...current, show }))}
          />
          <FilterSelect
            label="Section"
            value={section}
            items={[
              { value: "all", label: "All sections" },
              ...groups.map(({ id, label }) => ({ value: id, label })),
            ]}
            onChange={(section) => {
              setFilters((current) => ({ ...current, section }));
              if (section !== "all")
                setExpanded((current) => ({ ...current, [section]: true }));
            }}
          />
          <FilterSelect
            label="Change type"
            value={filters.change}
            items={changeOptions}
            onChange={(change) =>
              setFilters((current) => ({ ...current, change }))
            }
          />
        </FieldGroup>
        {!unavailable && (
          <p role="status" className="text-sm text-muted-foreground">
            {results.matching} of {results.total} rows
          </p>
        )}
        {unavailable ??
          (results.groups.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  {noDifferences
                    ? "No content differences"
                    : "No rows match these filters"}
                </EmptyTitle>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setFilters(
                      noDifferences
                        ? { ...initialFilters, show: "all" }
                        : { ...initialFilters, show: filters.show },
                    )
                  }
                >
                  {noDifferences ? "Show all rows" : "Clear filters"}
                </Button>
                {noDifferences && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setTab("pdfs");
                      if (pdfTab.current)
                        focusAndReveal(pdfTab.current, "nearest");
                    }}
                  >
                    Compare PDFs
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          ) : (
            results.groups.map((group, index) => {
              const open = expanded[group.id] ?? index === 0;
              return (
                <Collapsible
                  key={group.id}
                  open={open}
                  onOpenChange={(value) =>
                    setExpanded((current) => ({
                      ...current,
                      [group.id]: value,
                    }))
                  }
                >
                  <h2 className="min-w-0">
                    <CollapsibleTrigger
                      render={<Button variant="ghost" />}
                      className={cn(disclosureTriggerClassName, "min-h-8")}
                    >
                      <DisclosureChevron />
                      {group.owner === "resume" ? (
                        <FileText aria-hidden="true" data-icon="inline-start" />
                      ) : (
                        <CareerSectionIcon
                          kind={group.owner}
                          icon={group.icon}
                          data-icon="inline-start"
                        />
                      )}
                      <DisclosureLabel>
                        {group.label}{" "}
                        <span className="text-muted-foreground">
                          ({group.count})
                        </span>
                      </DisclosureLabel>
                    </CollapsibleTrigger>
                  </h2>
                  <CollapsibleContent>
                    {open && (
                      <ComparisonGroupContent group={group} pair={pair} />
                    )}
                  </CollapsibleContent>
                </Collapsible>
              );
            })
          ))}
      </TabsContent>
      <TabsContent value="pdfs" className="min-w-0">
        {tab === "pdfs" && pdfs}
      </TabsContent>
    </Tabs>
  );
}
