"use client";

import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import {
  type Dispatch,
  Fragment,
  type ReactNode,
  type Ref,
  type RefObject,
  type SetStateAction,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type {
  ComparisonPageGeometry,
  ComparisonPageNavigation,
} from "@/components/output/comparison-pdf-layer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { PdfViewportPosition } from "@/hooks/output/use-pdf-document";

/** Browser-only PDF.js viewer shared by every comparison pane. */
export const ComparisonPdfLayer = dynamic(
  () => import("@/components/output/comparison-pdf-layer"),
  { ssr: false },
);

export type ComparisonReading = {
  zoom: number | "fit-width";
  mobileId: string;
  positions: ReadonlyMap<string, RefObject<PdfViewportPosition>>;
};

type ReportGeometry = (
  url: string,
  geometry: ComparisonPageGeometry | null,
) => void;

/** Reading state and reporting callbacks for one visible pane. */
export type PdfComparisonPane = {
  id: string;
  label: "Left" | "Right";
  position: RefObject<PdfViewportPosition>;
  scale: number | null;
  reportGeometry: ReportGeometry;
  onFocus: () => void;
};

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

/** Frame one compared PDF with its name, status, and page controls.
 * @param props Side label and name, status text, loaded page navigation, refs for focus recovery, and the pane body.
 * @returns A labelled region.
 * @example <PdfPane label="Left" name="Application" status="PDF ready" navigation={navigation} onFocus={onFocus}>{viewer}</PdfPane>
 */
export function PdfPane({
  label,
  name,
  status,
  navigation,
  paneRef,
  headingRef,
  onFocus,
  children,
}: {
  label: string;
  name: string;
  status: string;
  navigation: ComparisonPageNavigation | null;
  paneRef?: Ref<HTMLElement>;
  headingRef?: Ref<HTMLHeadingElement>;
  onFocus: () => void;
  children: ReactNode;
}) {
  const headingId = useId();
  const countId = useId();
  const displayCount = navigation?.count ?? 0;
  const page = navigation?.page ?? 1;
  return (
    <section
      ref={paneRef}
      aria-labelledby={headingId}
      onFocusCapture={onFocus}
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1 basis-36">
          <h3
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="font-medium wrap-anywhere"
          >
            {label} · {name}
          </h3>
          <p role="status" className="text-xs text-muted-foreground">
            {status}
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
      {children}
    </section>
  );
}

/** Compare independently navigable PDFs at a shared physical zoom.
 * @param props Both sides with their toggle status, layout width class, reading state, and a pane renderer.
 * @returns Zoom controls with both panes, or one pane and a toggle when narrow.
 * @example <PdfComparison noun="Version" sides={sides} wide={wide} reading={reading} setReading={setReading}>{renderPane}</PdfComparison>
 */
export function PdfComparison({
  noun,
  sides,
  wide,
  reading,
  setReading,
  children,
}: {
  noun: "Resume" | "Version";
  sides: readonly { id: string; name: string; status: string }[];
  wide: boolean;
  reading: ComparisonReading;
  setReading: Dispatch<SetStateAction<ComparisonReading>>;
  children: (pane: PdfComparisonPane) => ReactNode;
}) {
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
  const activeId = sides.some(({ id }) => id === reading.mobileId)
    ? reading.mobileId
    : sides[0].id;
  const visible = wide ? sides : sides.filter(({ id }) => id === activeId);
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
          aria-label={`${noun} PDF to show`}
          value={[activeId]}
          onValueChange={([mobileId]) => {
            if (mobileId) chooseMobile(mobileId);
          }}
          variant="outline"
          className="w-full items-stretch"
        >
          {sides.map(({ id, name, status }, index) => (
            <ToggleGroupItem
              key={id}
              value={id}
              className="h-auto min-w-0 flex-1 flex-col items-start py-2 text-left whitespace-normal"
            >
              <span className="wrap-anywhere">
                {index === 0 ? "Left" : "Right"} · {name}
              </span>
              <span className="text-xs text-muted-foreground">{status}</span>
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
        {visible.map(({ id }) => (
          <Fragment key={id}>
            {children({
              id,
              label: id === sides[0].id ? "Left" : "Right",
              position: reading.positions.get(id)!,
              scale,
              reportGeometry,
              onFocus: () => {
                if (wide) chooseMobile(id);
              },
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
