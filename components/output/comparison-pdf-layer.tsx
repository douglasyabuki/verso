"use client";

import { PixelsPerInch } from "pdfjs-dist";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type PdfViewportPosition,
  type PdfViewPosition,
  usePdfDocument,
} from "@/hooks/output/use-pdf-document";
import type { PdfSource } from "@/types-and-constants/pdf-preview";

export type ComparisonPageGeometry = { width: number; available: number };

export type ComparisonPageNavigation = {
  page: number;
  count: number;
  go: (page: number) => void;
};

/** Load one saved PDF and stage it at the resume's current reading position. */
export default function ComparisonPdfLayer({
  source,
  label,
  position,
  scale,
  hidden,
  reportGeometry,
  reportNavigation,
  onPaint,
  onError,
}: {
  source: PdfSource;
  label: string;
  position: RefObject<PdfViewportPosition>;
  scale: number | null;
  hidden: boolean;
  reportGeometry: (
    url: string,
    geometry: ComparisonPageGeometry | null,
  ) => void;
  reportNavigation: (navigation: ComparisonPageNavigation) => void;
  onPaint: () => void;
  onError: (message: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const positionRef = useRef<PdfViewPosition>({ page: 1, scale: "page-width" });
  const previousLabel = useRef(label);
  const scaleValue = scale === null ? null : String(scale);
  const presentation = useRef({ active: !hidden, scale: scaleValue });
  const viewport = useMemo(() => ({ position, presentation }), [position]);
  useLayoutEffect(() => {
    presentation.current = { active: !hidden, scale: scaleValue };
  }, [hidden, scaleValue]);
  const {
    pdf,
    page,
    go,
    setScale,
    prepareViewport,
    updateViewport,
    viewportPaint,
    error,
  } = usePdfDocument({
    source,
    container,
    pages,
    positionRef,
    restorePosition: true,
    viewport,
  });
  const count = pdf?.numPages ?? 0;
  const [width, setWidth] = useState(0);
  const [available, setAvailable] = useState(0);
  const [readError, setReadError] = useState("");

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    void pdf.getPage(1).then(
      (sheet) => {
        if (!cancelled)
          setWidth(
            sheet.getViewport({ scale: PixelsPerInch.PDF_TO_CSS_UNITS }).width,
          );
      },
      () => {
        if (!cancelled) setReadError("The first PDF page could not be read.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pdf]);

  useLayoutEffect(() => {
    const scroller = container.current;
    if (!scroller) return;
    // Leave a margin and room for the PDF.js page border on both edges.
    const measure = () => setAvailable(Math.max(1, scroller.clientWidth - 32));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (width && available) reportGeometry(source.url, { width, available });
  }, [available, reportGeometry, source.url, width]);
  useLayoutEffect(
    () => () => reportGeometry(source.url, null),
    [reportGeometry, source.url],
  );

  useLayoutEffect(() => {
    const moved = previousLabel.current !== label;
    previousLabel.current = label;
    if (hidden) return;
    if (moved && scaleValue) {
      // Moving the keyed pane in the DOM can reset its scroll offsets.
      prepareViewport(true);
      return;
    }
    if (scaleValue) setScale(scaleValue);
    updateViewport();
  }, [hidden, label, prepareViewport, scaleValue, setScale, updateViewport]);

  useLayoutEffect(() => {
    if (!hidden && count) reportNavigation({ page, count, go });
  }, [count, go, hidden, page, reportNavigation]);

  useLayoutEffect(() => {
    if (error || readError) onError(error || readError);
    else if (hidden && prepareViewport()) onPaint();
  }, [
    error,
    hidden,
    onError,
    onPaint,
    prepareViewport,
    readError,
    scaleValue,
    viewportPaint,
  ]);

  return (
    <div
      inert={hidden}
      aria-hidden={hidden || undefined}
      className={hidden ? "invisible absolute inset-0" : "absolute inset-0"}
    >
      <div
        ref={container}
        role="region"
        aria-label={label}
        tabIndex={0}
        data-comparison-pdf-viewport=""
        className="absolute inset-0 [scrollbar-gutter:stable_both-edges] overflow-auto overscroll-x-contain [overflow-anchor:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <div ref={pages} className="pdfViewer" />
      </div>
    </div>
  );
}
