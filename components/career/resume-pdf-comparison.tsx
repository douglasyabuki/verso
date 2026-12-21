"use client";

import {
  type ComponentProps,
  type Dispatch,
  type SetStateAction,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  ComparisonPdfLayer,
  type ComparisonReading,
  PdfComparison,
  type PdfComparisonPane,
  PdfPane,
} from "@/components/career/pdf-comparison";
import { ResumeReadiness } from "@/components/career/resume-readiness";
import type { ComparisonPageNavigation } from "@/components/output/comparison-pdf-layer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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

function resumeName(resume: CareerResume) {
  return resume.name || "Untitled resume";
}

/** Short preparation status for a saved PDF in a comparison pane.
 * @param entry The coordinator's comparison entry for the resume.
 * @returns {string} Status text.
 * @example preparationStatus(coordinator.getComparison().get(resume.id))
 */
export function preparationStatus(entry: ComparisonPreview | undefined) {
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

/** One comparison pane showing a saved resume's PDF as the preview
 * coordinator prepares it, with retry and readiness issues.
 * @param props Pane props from `PdfComparison`, the coordinator, saved head, resume, its comparison entry, an issue opener, and an optional pane name.
 * @returns The pane.
 * @example <ResumePdfSide {...pane} coordinator={coordinator} head={head} resume={resume} entry={entry} onIssue={onIssue} />
 */
export function ResumePdfSide({
  coordinator,
  head,
  resume,
  entry,
  onIssue,
  name = resumeName(resume),
  label,
  position,
  scale,
  reportGeometry,
  onFocus,
}: PdfComparisonPane & {
  coordinator: LivePreview;
  head: CareerHead;
  resume: CareerResume;
  entry: ComparisonPreview | undefined;
  onIssue: (target: ResumeOutputTarget) => void;
  name?: string;
}) {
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
    <PdfPane
      paneRef={pane}
      headingRef={heading}
      label={label}
      name={name}
      status={[
        previous ? `Previous saved PDF · Revision ${displayed.revision}` : "",
        failure
          ? "PDF preview failed"
          : waiting
            ? "Preparing saved PDF…"
            : preparationStatus(entry),
      ]
        .filter(Boolean)
        .join(" · ")}
      navigation={navigation}
      onFocus={onFocus}
    >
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
    </PdfPane>
  );
}

/** Compare saved resume PDFs prepared by the preview coordinator.
 * @param props Preview coordinator, saved head, both resumes, and the comparison's reading state.
 * @returns The shared PDF comparison with readiness issues per resume.
 * @example <ResumePdfComparison coordinator={coordinator} head={head} resumes={[left, right]} wide={wide} reading={reading} setReading={setReading} onIssue={onIssue} />
 */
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
  return (
    <PdfComparison
      noun="Resume"
      sides={resumes.map((resume) => ({
        id: resume.id,
        name: resumeName(resume),
        status: preparationStatus(snapshot.get(resume.id)),
      }))}
      wide={wide}
      reading={reading}
      setReading={setReading}
    >
      {(pane) => (
        <ResumePdfSide
          {...pane}
          coordinator={coordinator}
          head={head}
          resume={resumes.find(({ id }) => id === pane.id)!}
          entry={snapshot.get(pane.id)}
          onIssue={onIssue}
        />
      )}
    </PdfComparison>
  );
}
