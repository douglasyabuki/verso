"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  ComparisonView,
  useComparison,
} from "@/components/career/comparison-view";
import {
  ComparisonPdfLayer,
  type ComparisonReading,
  PdfComparison,
  type PdfComparisonPane,
  PdfPane,
} from "@/components/career/pdf-comparison";
import {
  preparationStatus,
  ResumePdfSide,
} from "@/components/career/resume-pdf-comparison";
import {
  useVersionList,
  versionDate,
  versionLabel,
} from "@/components/career/resume-versions";
import type { ComparisonPageNavigation } from "@/components/output/comparison-pdf-layer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { buildVersionComparison } from "@/lib/career/resume-comparison";
import {
  comparisonPair,
  CURRENT_SAVED,
  frozenGroups,
} from "@/lib/career/versions";
import { errorMessage } from "@/lib/error-message";
import type { CareerController, CareerState } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import type { LivePreview } from "@/stores/output/live-preview";
import type {
  CareerResume,
  ResumeOutputTarget,
} from "@/types-and-constants/career";
import type {
  VersionListItem,
  VersionMetadata,
} from "@/types-and-constants/versions";

/** Label of the comparison side that shows the resume as it is saved now. */
const CURRENT_LABEL = "Current saved resume";

/** One compared side: a stored version, or the current saved resume without one. */
type ComparedSide = { id: string; version?: VersionListItem };

type VersionPart<T> = { value?: T; error?: string };

const loadSnapshot = (controller: CareerController, version: VersionMetadata) =>
  controller.versionPart(version, "snapshot");
const loadPdf = async (
  controller: CareerController,
  version: VersionMetadata,
) => URL.createObjectURL(await controller.versionPart(version, "pdf"));
const revokePdf = (url: string) => URL.revokeObjectURL(url);

/** Hold one stored part for each compared version and release it when the
 * version leaves the comparison or the view closes.
 * @param controller Version reader.
 * @param versions Compared versions; memoize the list.
 * @param load Stable reader for the part.
 * @param release Stable cleanup for a loaded part.
 * @returns Loaded parts or errors by version ID, and a retry for one version.
 * @example const { parts, retry } = useVersionParts(controller, pair, loadPdf, revokePdf)
 */
function useVersionParts<T>(
  controller: CareerController,
  versions: readonly VersionMetadata[],
  load: (controller: CareerController, version: VersionMetadata) => Promise<T>,
  release?: (value: T) => void,
) {
  const [parts, setParts] = useState<ReadonlyMap<string, VersionPart<T>>>(
    () => new Map(),
  );
  const held = useRef(new Map<string, VersionPart<T>>());
  const start = useCallback(
    (version: VersionMetadata) => {
      const { versionId } = version;
      const entry: VersionPart<T> = {};
      held.current.set(versionId, entry);
      const settle = (part: VersionPart<T>) =>
        setParts((current) => new Map(current).set(versionId, part));
      load(controller, version).then(
        (value) => {
          if (held.current.get(versionId) !== entry) {
            release?.(value);
            return;
          }
          entry.value = value;
          settle({ value });
        },
        (error) => {
          if (held.current.get(versionId) === entry)
            settle({ error: errorMessage(error) });
        },
      );
    },
    [controller, load, release],
  );
  const drop = useCallback(
    (versionId: string) => {
      const entry = held.current.get(versionId);
      held.current.delete(versionId);
      if (entry?.value !== undefined) release?.(entry.value);
      setParts((current) => {
        if (!current.has(versionId)) return current;
        const next = new Map(current);
        next.delete(versionId);
        return next;
      });
    },
    [release],
  );
  useEffect(() => {
    const ids = new Set(versions.map(({ versionId }) => versionId));
    for (const id of [...held.current.keys()]) if (!ids.has(id)) drop(id);
    for (const version of versions)
      if (!held.current.has(version.versionId)) start(version);
  }, [drop, start, versions]);
  useEffect(() => {
    const entries = held.current;
    return () => {
      for (const id of [...entries.keys()]) drop(id);
    };
  }, [drop]);
  const retry = useCallback(
    (version: VersionMetadata) => {
      drop(version.versionId);
      start(version);
    },
    [drop, start],
  );
  return { parts, retry };
}

function VersionPdfSide({
  version,
  part,
  retry,
  label,
  position,
  scale,
  reportGeometry,
  onFocus,
}: PdfComparisonPane & {
  version: VersionMetadata;
  part: VersionPart<string> | undefined;
  retry: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [navigation, setNavigation] = useState<{
    url: string;
    value: ComparisonPageNavigation;
  } | null>(null);
  const [failure, setFailure] = useState<{ url: string; message: string }>();
  // The viewer restores its reading position while hidden, then appears.
  const [painted, setPainted] = useState<string>();
  const url = part?.value;
  const name = versionDate(version.capturedAt);
  const error =
    part?.error ?? (url && failure?.url === url ? failure.message : undefined);
  const loaded = url !== undefined && navigation?.url === url && !error;
  const report = useCallback(
    (value: ComparisonPageNavigation) => {
      if (url) setNavigation({ url, value });
    },
    [url],
  );
  return (
    <PdfPane
      label={label}
      name={name}
      headingRef={heading}
      status={
        error ? "PDF unavailable" : loaded ? "Private PDF" : "Loading PDF…"
      }
      navigation={loaded ? navigation.value : null}
      onFocus={onFocus}
    >
      <div className="relative h-[clamp(16rem,65dvh,60rem)] bg-preview-surface">
        {!loaded && (
          <div className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted-foreground">
            {error ? (
              "This PDF could not be displayed."
            ) : (
              <Skeleton
                aria-hidden="true"
                className="aspect-[1/1.414] w-24 motion-reduce:animate-none"
              />
            )}
          </div>
        )}
        {url && !error && (
          <ComparisonPdfLayer
            key={url}
            source={{
              key: version.versionId,
              url,
              fileName: `version-${version.versionId}.pdf`,
            }}
            label={`${label} PDF pages for the version from ${name}`}
            position={position}
            scale={scale}
            hidden={painted !== url}
            reportGeometry={reportGeometry}
            reportNavigation={report}
            onPaint={() => setPainted(url)}
            onError={(message) => setFailure({ url, message })}
          />
        )}
      </div>
      {error && (
        <div className="flex flex-wrap items-start gap-2 border-t p-3">
          <Alert variant="destructive">
            <AlertTitle>{label} PDF error</AlertTitle>
            <AlertDescription className="wrap-anywhere">
              {error}
            </AlertDescription>
          </Alert>
          <Button
            size="sm"
            variant="outline"
            aria-label={`Retry PDF for ${label.toLowerCase()} version from ${name}`}
            onClick={() => {
              retry();
              heading.current?.focus();
            }}
          >
            Retry PDF
          </Button>
        </div>
      )}
    </PdfPane>
  );
}

/** Show the stored PDFs while their tab is open; leaving it releases them.
 * The current saved resume's PDF comes from the preview coordinator with its
 * readiness issues, as in resume comparison. */
function VersionPdfs({
  controller,
  coordinator,
  head,
  resume,
  pair,
  onIssue,
  wide,
  reading,
  setReading,
}: {
  controller: CareerController;
  coordinator: LivePreview;
  head: CareerHead;
  resume: CareerResume;
  pair: readonly ComparedSide[];
  onIssue: (target: ResumeOutputTarget) => void;
  wide: boolean;
  reading: ComparisonReading;
  setReading: Parameters<typeof PdfComparison>[0]["setReading"];
}) {
  const stored = useMemo(
    () => pair.flatMap(({ version }) => version ?? []),
    [pair],
  );
  const { parts, retry } = useVersionParts(
    controller,
    stored,
    loadPdf,
    revokePdf,
  );
  const prepared = useSyncExternalStore(
    coordinator.subscribeComparison,
    coordinator.getComparison,
    coordinator.getComparison,
  );
  return (
    <PdfComparison
      noun="Version"
      sides={pair.map(({ id, version }) => {
        if (!version)
          return {
            id,
            name: CURRENT_LABEL,
            status: preparationStatus(prepared.get(resume.id)),
          };
        const part = parts.get(id);
        return {
          id,
          name: versionDate(version.capturedAt),
          status: part?.error
            ? "PDF unavailable"
            : part
              ? "Private PDF"
              : "Loading PDF…",
        };
      })}
      wide={wide}
      reading={reading}
      setReading={setReading}
    >
      {(pane) => {
        const version = pair.find(({ id }) => id === pane.id)?.version;
        return version ? (
          <VersionPdfSide
            {...pane}
            version={version}
            part={parts.get(pane.id)}
            retry={() => retry(version)}
          />
        ) : (
          <ResumePdfSide
            {...pane}
            coordinator={coordinator}
            head={head}
            resume={resume}
            entry={prepared.get(resume.id)}
            onIssue={onIssue}
            // The page subtitle names the resume, so a long name never wraps the pane header.
            name={CURRENT_LABEL}
          />
        );
      }}
    </PdfComparison>
  );
}

/** Compare two private versions of one resume from their stored content and
 * PDFs, or one version with the resume as it is saved now.
 * @param props Controller with its current state, the owning resume, the version that opened the view, whether it opened against the current saved resume, the preview coordinator and issue opener for that side, and a way back to Versions.
 * @returns The shared comparison, or why the version cannot be compared.
 * @example <VersionComparison controller={controller} state={state} resume={resume} versionId={id} withCurrent={false} coordinator={coordinator} onIssue={openIssue} back={openVersions} />
 */
export function VersionComparison({
  controller,
  state,
  resume,
  versionId,
  withCurrent = false,
  coordinator,
  onIssue,
  back,
}: {
  controller: CareerController;
  state: CareerState;
  resume: CareerResume;
  versionId: string;
  withCurrent?: boolean;
  coordinator: LivePreview;
  onIssue: (target: ResumeOutputTarget) => void;
  back: () => void;
}) {
  const { versions, error: listError } = useVersionList(
    controller,
    state,
    resume.id,
  );
  const [chosen, setChosen] = useState<readonly [string, string] | null>(null);
  const stored = (id: string) =>
    Boolean(versions?.some((version) => version.versionId === id));
  const anchor = chosen
    ? (chosen.find(stored) ?? versions?.[0]?.versionId ?? "")
    : versionId;
  // A single version, or a pair that included it, compares with the current
  // saved resume; otherwise with the nearest older version.
  const suggested =
    versions &&
    (stored(anchor) &&
    (versions.length < 2 ||
      (chosen ? chosen.includes(CURRENT_SAVED) : withCurrent))
      ? ([anchor, CURRENT_SAVED] as const)
      : comparisonPair(versions, anchor));
  const current =
    chosen?.every((id) => id === CURRENT_SAVED || stored(id)) && chosen;
  const ids = current || suggested;
  // Keep the opened pair when another tab adds a version.
  if (ids && (chosen?.[0] !== ids[0] || chosen[1] !== ids[1])) setChosen(ids);
  const leftId = ids?.[0];
  const rightId = ids?.[1];
  const pair = useMemo(
    () =>
      [leftId, rightId].flatMap((id): ComparedSide[] => {
        if (id === CURRENT_SAVED) return [{ id }];
        const version = versions?.find((item) => item.versionId === id);
        return version ? [{ id: version.versionId, version }] : [];
      }),
    [leftId, rightId, versions],
  );
  const storedPair = useMemo(
    () => pair.flatMap(({ version }) => version ?? []),
    [pair],
  );
  const comparison = useComparison(leftId, rightId);
  const { parts, retry } = useVersionParts(
    controller,
    storedPair,
    loadSnapshot,
  );
  const head = state.head;
  const savedResume = head?.document.resumes.find(({ id }) => id === resume.id);
  const comparesCurrent = pair.some(({ version }) => !version);
  const currentGroups = useMemo(
    () =>
      comparesCurrent && head && savedResume
        ? frozenGroups(head.document, savedResume)
        : undefined,
    [comparesCurrent, head, savedResume],
  );
  // Prepare the current saved PDF only while its tab shows it.
  const preparing = comparesCurrent && comparison.tab === "pdfs";
  useLayoutEffect(() => () => coordinator.compare([], []), [coordinator]);
  useLayoutEffect(() => {
    const ids = comparesCurrent ? [resume.id] : [];
    coordinator.compare(ids, preparing ? ids : []);
  }, [comparesCurrent, coordinator, preparing, resume.id]);
  const sideGroups = pair.map(({ id, version }) =>
    version ? parts.get(id)?.value?.groups : currentGroups,
  );
  const partError = storedPair
    .map(({ versionId }) => parts.get(versionId)?.error)
    .find(Boolean);
  const [leftGroups, rightGroups] = sideGroups;
  const { groups, error } = useMemo(() => {
    if (partError || !leftGroups || !rightGroups)
      return { groups: [], error: partError };
    try {
      return { groups: buildVersionComparison(leftGroups, rightGroups) };
    } catch (failure) {
      return { groups: [], error: errorMessage(failure) };
    }
  }, [leftGroups, partError, rightGroups]);
  const unavailable = useRef<HTMLDivElement>(null);
  const missing = Boolean(versions && pair.length < 2);
  useLayoutEffect(() => {
    // A version deleted elsewhere can remove the focused control.
    if (missing && document.activeElement === document.body)
      unavailable.current?.focus();
  }, [missing]);

  if (!versions)
    return listError ? (
      <Alert variant="destructive">
        <AlertTitle>Versions could not be loaded</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-2">
          {listError}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void controller.loadVersions()}
          >
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    ) : (
      <p role="status" className="text-sm text-muted-foreground">
        Loading versions…
      </p>
    );
  if (pair.length < 2 || !head) {
    return (
      <Empty ref={unavailable} tabIndex={-1}>
        <EmptyHeader>
          <EmptyTitle>Version unavailable</EmptyTitle>
          <EmptyDescription>
            This version was deleted or does not belong to this resume.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={back}>
            Back to versions
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  const currentSide = {
    id: CURRENT_SAVED,
    label: CURRENT_LABEL,
    language: savedResume?.language ?? resume.language,
    color: resume.color,
  };
  const side = ({ version }: ComparedSide) =>
    version
      ? {
          id: version.versionId,
          label: versionLabel(version),
          language: parts.get(version.versionId)?.value?.input.language ?? "",
          color: resume.color,
        }
      : currentSide;
  return (
    <ComparisonView
      noun="version"
      description={
        comparesCurrent
          ? "Comparing the content saved with a version and the resume as it is saved now."
          : "Comparing the content saved with each version."
      }
      comparison={comparison}
      items={[
        ...versions.map((version) => side({ id: version.versionId, version })),
        currentSide,
      ]}
      pair={[side(pair[0]), side(pair[1])]}
      onPair={setChosen}
      groups={groups}
      unavailable={
        error ? (
          <Alert variant="destructive">
            <AlertTitle>Version content unavailable</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {error}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  for (const version of storedPair)
                    if (!parts.get(version.versionId)?.value) retry(version);
                }}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : leftGroups && rightGroups ? undefined : (
          <p role="status" className="text-sm text-muted-foreground">
            Loading version content…
          </p>
        )
      }
      pdfs={
        <VersionPdfs
          controller={controller}
          coordinator={coordinator}
          head={head}
          resume={savedResume ?? resume}
          pair={pair}
          onIssue={onIssue}
          wide={comparison.wide}
          reading={comparison.reading}
          setReading={comparison.setReading}
        />
      }
    />
  );
}
