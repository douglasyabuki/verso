"use client";

import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import {
  type ComponentProps,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { ResumeReadiness } from "@/components/career/resume-readiness";
import type {
  ComparisonPageGeometry,
  ComparisonPageNavigation,
} from "@/components/output/comparison-pdf-layer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { PdfViewportPosition } from "@/hooks/output/use-pdf-document";
import { keepOverflowMessage } from "@/lib/career/output";
import type { CareerHead } from "@/stores/career/persistence";
import type {
  ComparisonPreview,
  LivePreview,
  SavedPreview,
} from "@/stores/output/live-preview";
import type {
  CareerResume,
  ResumeOutputTarget,
} from "@/types-and-constants/career";

const ComparisonPdfLayer = dynamic(
  () => import("@/components/output/comparison-pdf-layer"),
  { ssr: false },
);

function RetainedComparisonPdfLayer({
  coordinator,
  saved,
  ...props
}: ComponentProps<typeof ComparisonPdfLayer> & {
  coordinator: LivePreview;
  saved: SavedPreview;
}) {
  useLayoutEffect(() => coordinator.retainOutput(saved), [coordinator, saved]);
  return <ComparisonPdfLayer {...props} />;
}

export type ComparisonReading = {
  zoom: number | "fit-width";
  mobileId: string;
  positions: ReadonlyMap<string, RefObject<PdfViewportPosition>>;
};

type ReportGeometry = (
  url: string,
  geometry: ComparisonPageGeometry | null,
) => void;

function resumeName(resume: CareerResume) {
  return resume.name || "Untitled resume";
}

function preparationStatus(entry: ComparisonPreview | undefined) {
  switch (entry?.phase) {
    case "ready":
      return "PDF ready";
    case "blocked":
      return "PDF blocked";
    case "failed":
      return "PDF preparation failed";
    default:
      return "Preparing saved PDF…";
  }
}

function PdfControlInput({
  label,
  descriptionId,
  value,
  inputMode,
  disabled,
  onCommit,
}: {
  label: string;
  descriptionId?: string;
  value: string;
  inputMode: "numeric" | "decimal";
  disabled: boolean;
  onCommit: (text: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text !== null) onCommit(text.trim());
    setText(null);
  };
  return (
    <Input
      appearance="utility"
      type="text"
      inputMode={inputMode}
      className={
        inputMode === "numeric"
          ? "h-7 w-12 text-center"
          : "h-7 w-16 text-center"
      }
      aria-label={label}
      aria-describedby={descriptionId}
      value={text ?? value}
      disabled={disabled}
      onChange={(event) => setText(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
        else if (event.key === "Escape") setText(null);
      }}
    />
  );
}

function ResumePdfSide({
  coordinator,
  head,
  resume,
  label,
  entry,
  position,
  scale,
  reportGeometry,
  onFocus,
  onIssue,
}: {
  coordinator: LivePreview;
  head: CareerHead;
  resume: CareerResume;
  label: string;
  entry: ComparisonPreview | undefined;
  position: RefObject<PdfViewportPosition>;
  scale: number | null;
  reportGeometry: ReportGeometry;
  onFocus: () => void;
  onIssue: (target: ResumeOutputTarget) => void;
}) {
  const headingId = useId();
  const countId = useId();
  const pane = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [displayed, setDisplayed] = useState<SavedPreview | null>(null);
  const [reported, setReported] = useState<ComparisonPageNavigation | null>(
    null,
  );
  const [viewFailure, setViewFailure] = useState<{
    url: string;
    message: string;
  }>();
  const [retrying, setRetrying] = useState(false);
  const output = entry?.output;
  const navigation = displayed ? reported : null;
  const displayCount = navigation?.count ?? 0;
  const page = navigation?.page ?? 1;
  const viewerError =
    viewFailure?.url === output?.url ? viewFailure?.message : undefined;
  const candidate =
    output && output.url !== displayed?.url && !viewerError ? output : null;
  const waiting =
    entry?.head !== head ||
    entry.phase === "pending" ||
    entry.phase === "updating" ||
    Boolean(candidate);
  const previous =
    displayed &&
    (entry?.head !== head ||
      entry.phase !== "ready" ||
      displayed.url !== output?.url);
  const failure =
    entry?.failure ?? (viewerError ? { message: viewerError, log: "" } : null);
  const retryBusy = retrying && !failure && waiting;
  const failed = Boolean(failure);

  useLayoutEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement !== document.body) return;
    (
      pane.current?.querySelector<HTMLElement>(
        "[data-comparison-pdf-viewport]",
      ) ?? heading.current
    )?.focus({ preventScroll: true });
  }, [displayed]);
  useLayoutEffect(() => {
    if (!retrying || retryBusy) return;
    if (!failed && document.activeElement === retry.current)
      heading.current?.focus();
    const frame = requestAnimationFrame(() => setRetrying(false));
    return () => cancelAnimationFrame(frame);
  }, [failed, retryBusy, retrying]);

  const rememberViewportFocus = () => {
    const scroller = document.activeElement?.closest(
      "[data-comparison-pdf-viewport]",
    );
    restoreFocus.current = Boolean(
      scroller && pane.current?.contains(scroller),
    );
  };
  const promote = (saved: SavedPreview) => {
    const latest = coordinator.getComparison().get(resume.id);
    if (latest?.head === head && latest.output?.url === saved.url) {
      rememberViewportFocus();
      setDisplayed(saved);
    }
  };

  return (
    <section
      ref={pane}
      aria-labelledby={headingId}
      onFocusCapture={onFocus}
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1 basis-36">
          <h3
            id={headingId}
            ref={heading}
            tabIndex={-1}
            className="font-medium wrap-anywhere"
          >
            {label} · {resumeName(resume)}
          </h3>
          <p role="status" className="text-xs text-muted-foreground">
            {[
              previous
                ? `Previous saved PDF · Revision ${displayed.revision}`
                : "",
              failure
                ? "PDF preview failed"
                : waiting
                  ? "Preparing saved PDF…"
                  : preparationStatus(entry),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {navigation && (
          <div
            role="group"
            aria-label={`${label} PDF page controls`}
            className="flex shrink-0 items-center gap-1.5"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous page"
              disabled={page <= 1}
              focusableWhenDisabled
              className="aria-disabled:opacity-50"
              onClick={() => navigation.go(page - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <PdfControlInput
              inputMode="numeric"
              label={`${label} PDF page number`}
              descriptionId={countId}
              value={String(page)}
              disabled={displayCount === 1}
              onCommit={(value) => {
                const number = Number(value);
                if (
                  /^\d+$/.test(value) &&
                  number >= 1 &&
                  number <= displayCount
                )
                  navigation.go(number);
              }}
            />
            <span id={countId} className="text-xs text-muted-foreground">
              <span aria-hidden="true">/ {displayCount}</span>
              <span className="sr-only">of {displayCount}</span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next page"
              disabled={page >= displayCount}
              focusableWhenDisabled
              className="aria-disabled:opacity-50"
              onClick={() => navigation.go(page + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </header>
      {displayed?.keepOverflow?.length ? (
        <p
          role="status"
          className="border-b bg-attention px-3 py-2 text-xs text-attention-foreground"
        >
          {keepOverflowMessage(displayed.keepOverflow)}
        </p>
      ) : null}
      <div className="relative h-[clamp(16rem,65dvh,60rem)] bg-preview-surface">
        {!displayed && (
          <div className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted-foreground">
            {entry?.phase === "blocked" ? (
              "Open Issues to see what this resume needs for PDF output."
            ) : failure ? (
              "This PDF could not be displayed."
            ) : (
              <Skeleton
                aria-hidden="true"
                className="aspect-[1/1.414] w-24 motion-reduce:animate-none"
              />
            )}
          </div>
        )}
        {[displayed, candidate].map(
          (saved, index) =>
            saved && (
              <RetainedComparisonPdfLayer
                key={saved.url}
                coordinator={coordinator}
                saved={saved}
                source={{
                  key: saved.key,
                  url: saved.url,
                  fileName: `${resumeName(resume)}.pdf`,
                }}
                label={`${label} PDF pages for ${resumeName(resume)}`}
                position={position}
                scale={scale}
                hidden={index === 1}
                reportGeometry={reportGeometry}
                reportNavigation={setReported}
                onPaint={() => {
                  if (index === 1) promote(saved);
                }}
                onError={(message) => {
                  if (displayed?.url === saved.url) {
                    rememberViewportFocus();
                    setReported(null);
                    setDisplayed(null);
                  }
                  if (
                    coordinator.getComparison().get(resume.id)?.output?.url ===
                    saved.url
                  )
                    setViewFailure({ url: saved.url, message });
                }}
              />
            ),
        )}
      </div>
      {(failure || retrying) && (
        <div className="flex flex-wrap items-start gap-2 border-t p-3">
          {failure && (
            <Alert variant="destructive">
              <AlertTitle>{label} PDF error</AlertTitle>
              <AlertDescription>
                <details>
                  <summary>Technical details</summary>
                  <p className="wrap-anywhere">{failure.message}</p>
                  {failure.log && (
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap">
                      {failure.log}
                    </pre>
                  )}
                </details>
              </AlertDescription>
            </Alert>
          )}
          <Button
            ref={retry}
            size="sm"
            variant="outline"
            aria-disabled={retryBusy}
            aria-label={`Retry PDF for ${label.toLowerCase()} resume ${resumeName(resume)}`}
            onClick={() => {
              if (retryBusy || !failure) return;
              setRetrying(true);
              setViewFailure(undefined);
              if (entry?.phase === "failed")
                coordinator.retryComparison(resume.id);
            }}
          >
            Retry PDF
          </Button>
        </div>
      )}
      {entry?.issues && (
        <ResumeReadiness
          document={head.document}
          resume={resume}
          issues={entry.issues}
          onIssue={onIssue}
        />
      )}
    </section>
  );
}

/** Compare independently navigable saved PDFs at a shared physical zoom. */
export function ResumePdfComparison({
  coordinator,
  head,
  resumes,
  wide,
  reading,
  setReading,
  onIssue,
}: {
  coordinator: LivePreview;
  head: CareerHead;
  resumes: readonly [CareerResume, CareerResume];
  wide: boolean;
  reading: ComparisonReading;
  setReading: Dispatch<SetStateAction<ComparisonReading>>;
  onIssue: (target: ResumeOutputTarget) => void;
}) {
  const snapshot = useSyncExternalStore(
    coordinator.subscribeComparison,
    coordinator.getComparison,
    coordinator.getComparison,
  );
  const [geometries, setGeometries] = useState<
    ReadonlyMap<string, ComparisonPageGeometry>
  >(() => new Map());
  const switchRef = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const resizeFocus = useRef<Element | null>(null);
  const previousWide = useRef(wide);

  const reportGeometry: ReportGeometry = useCallback((url, geometry) => {
    setGeometries((current) => {
      if (!geometry && !current.has(url)) return current;
      const next = new Map(current);
      if (geometry) next.set(url, geometry);
      else next.delete(url);
      return next;
    });
  }, []);
  const activeId = resumes.some(({ id }) => id === reading.mobileId)
    ? reading.mobileId
    : resumes[0].id;
  const visible = wide ? resumes : resumes.filter(({ id }) => id === activeId);
  const fitScale = geometries.size
    ? Math.min(
        ...Array.from(
          geometries.values(),
          ({ available, width }) => available / width,
        ),
      )
    : null;
  const scale = reading.zoom === "fit-width" ? fitScale : reading.zoom;
  const percent = Math.round(
    (reading.zoom === "fit-width" ? (fitScale ?? 1) : reading.zoom) * 100,
  );
  const chooseMobile = (mobileId: string) =>
    setReading((current) =>
      current.mobileId === mobileId ? current : { ...current, mobileId },
    );
  const chooseZoom = (value: number) =>
    setReading((current) => ({
      ...current,
      zoom: Math.max(25, Math.min(400, value)) / 100,
    }));

  useLayoutEffect(() => {
    if (previousWide.current !== wide) {
      previousWide.current = wide;
      const focused = resizeFocus.current;
      if (
        focused &&
        !focused.isConnected &&
        document.activeElement === document.body
      ) {
        if (wide) toolbar.current?.focus({ preventScroll: true });
        else
          switchRef.current
            ?.querySelector<HTMLButtonElement>("[aria-pressed=true]")
            ?.focus({ preventScroll: true });
      }
    }
  }, [wide]);

  return (
    <div
      className="flex flex-col gap-4"
      onFocusCapture={(event) => {
        resizeFocus.current = event.target;
      }}
    >
      {!wide && (
        <ToggleGroup
          ref={switchRef}
          aria-label="Resume PDF to show"
          value={[activeId]}
          onValueChange={([mobileId]) => {
            if (mobileId) chooseMobile(mobileId);
          }}
          variant="outline"
          className="w-full items-stretch"
        >
          {resumes.map((resume, index) => (
            <ToggleGroupItem
              key={resume.id}
              value={resume.id}
              className="h-auto min-w-0 flex-1 flex-col items-start py-2 text-left whitespace-normal"
            >
              <span className="wrap-anywhere">
                {index === 0 ? "Left" : "Right"} · {resumeName(resume)}
              </span>
              <span className="text-xs text-muted-foreground">
                {preparationStatus(snapshot.get(resume.id))}
              </span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      <div
        ref={toolbar}
        role="group"
        aria-label="Shared PDF zoom controls"
        tabIndex={-1}
        className="flex flex-wrap gap-x-4 gap-y-2 rounded-lg border p-2"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom out"
            disabled={fitScale === null || percent <= 25}
            focusableWhenDisabled
            className="aria-disabled:opacity-50"
            onClick={() => chooseZoom(percent - 10)}
          >
            <Minus aria-hidden="true" />
          </Button>
          <PdfControlInput
            inputMode="decimal"
            label="Comparison PDF zoom"
            value={`${percent}%`}
            disabled={fitScale === null}
            onCommit={(text) => {
              const value = Number(text.replace(/%$/, ""));
              if (
                /^\d+(?:\.\d+)?%?$/.test(text) &&
                Number.isFinite(value) &&
                value > 0
              )
                chooseZoom(value);
            }}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom in"
            disabled={fitScale === null || percent >= 400}
            focusableWhenDisabled
            className="aria-disabled:opacity-50"
            onClick={() => chooseZoom(percent + 10)}
          >
            <Plus aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={reading.zoom === "fit-width"}
            onClick={() =>
              setReading((current) => ({ ...current, zoom: "fit-width" }))
            }
          >
            Fit width
          </Button>
        </div>
      </div>
      <div
        className={
          wide ? "grid grid-cols-2 items-start gap-4" : "grid grid-cols-1"
        }
      >
        {visible.map((resume) => (
          <ResumePdfSide
            key={resume.id}
            coordinator={coordinator}
            head={head}
            resume={resume}
            label={resume.id === resumes[0].id ? "Left" : "Right"}
            entry={snapshot.get(resume.id)}
            position={reading.positions.get(resume.id)!}
            scale={scale}
            reportGeometry={reportGeometry}
            onFocus={() => {
              if (wide) chooseMobile(resume.id);
            }}
            onIssue={onIssue}
          />
        ))}
      </div>
    </div>
  );
}
