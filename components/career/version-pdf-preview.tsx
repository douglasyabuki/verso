"use client";

import {
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import LazyPdfPreview from "@/components/output/lazy-pdf-preview";
import { PdfPreviewPlaceholder } from "@/components/output/pdf-preview-placeholder";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { versionPdfFilename } from "@/lib/career/pdf-filename";
import { errorMessage } from "@/lib/error-message";
import type { CareerController, CareerState } from "@/stores/career/controller";
import type { VersionMetadata } from "@/types-and-constants/versions";

/** Identify the active storage lifetime without tying a preview to ordinary Saves. */
export function versionPreviewLifetime({ head, durable }: CareerState) {
  return JSON.stringify([
    head?.workspaceId,
    head?.generation,
    head?.collectionId,
    durable,
  ]);
}

type VersionPdfRequest = {
  controller: CareerController;
  lifetime: string;
  version: VersionMetadata;
  /** The resume's current saved "Add capture date" setting. */
  appendDate: boolean;
};

function VersionPdfReader({
  controller,
  lifetime,
  version,
  appendDate,
  onReadError,
  onViewerError,
}: VersionPdfRequest & {
  onReadError: (message: string) => void;
  onViewerError: () => void;
}) {
  const [file, setFile] = useState<{ url: string; base: string }>();

  useLayoutEffect(() => {
    let cancelled = false;
    let ownedUrl: string | undefined;
    const current = () =>
      !cancelled &&
      versionPreviewLifetime(controller.getSnapshot()) === lifetime;

    void Promise.all([
      controller.versionPart(version, "pdf"),
      controller.versionPdfBase(version),
    ])
      .then(([pdf, base]) => {
        if (!current()) return;
        ownedUrl = URL.createObjectURL(pdf);
        setFile({ url: ownedUrl, base });
      })
      .catch((error: unknown) => {
        if (!current()) return;
        onReadError(errorMessage(error));
        void controller.loadVersions();
      });

    return () => {
      cancelled = true;
      if (ownedUrl) URL.revokeObjectURL(ownedUrl);
    };
  }, [controller, lifetime, onReadError, version]);

  return file ? (
    <LazyPdfPreview
      document={{
        key: `${version.collectionId}/${version.versionId}`,
        url: file.url,
        fileName: versionPdfFilename(file.base, version.capturedAt, appendDate),
      }}
      onDocumentError={onViewerError}
    />
  ) : (
    <PdfPreviewPlaceholder
      title="Loading version PDF…"
      description="Opening the stored copy of this version."
      busy
    />
  );
}

function VersionPdfBody({
  heading,
  ...request
}: VersionPdfRequest & { heading: RefObject<HTMLHeadingElement | null> }) {
  const body = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();
  const fail = useCallback(
    (message: string) => {
      if (body.current?.contains(document.activeElement))
        heading.current?.focus();
      setError(message);
    },
    [heading],
  );

  return (
    <div
      ref={body}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      {error !== undefined ? (
        <div className="flex flex-col items-start gap-3 overflow-auto p-4">
          <Alert variant="destructive">
            <AlertTitle>PDF could not be displayed</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
          <Button
            variant="outline"
            onClick={() => {
              heading.current?.focus();
              setError(undefined);
            }}
          >
            Retry PDF
          </Button>
        </div>
      ) : (
        <VersionPdfReader
          {...request}
          onReadError={fail}
          onViewerError={() => fail("The stored PDF could not be opened.")}
        />
      )}
    </div>
  );
}

/** Preview one saved version while the Versions view owns the dialog selection. */
export function VersionPdfPreview({
  open,
  missing,
  date,
  resumeName,
  onClose,
  finalFocus,
  ...request
}: VersionPdfRequest & {
  open: boolean;
  missing: boolean;
  date: string;
  resumeName: string;
  onClose: () => void;
  finalFocus: () => HTMLElement | null;
}) {
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    if (open && missing) heading.current?.focus();
  }, [open, missing]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex h-[calc(100dvh-2rem)] max-h-[56rem] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 data-[size=default]:max-w-5xl data-[size=default]:sm:max-w-5xl"
        initialFocus={heading}
        finalFocus={finalFocus}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b p-4">
          <div className="flex min-w-0 flex-col items-start gap-1">
            <DialogTitle
              tabIndex={-1}
              ref={heading}
              className="focus-visible:outline-offset-2"
            >
              Preview PDF
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {resumeName || "Untitled resume"} · Captured{" "}
              <time dateTime={request.version.capturedAt}>{date}</time>
            </DialogDescription>
          </div>
          <DialogCancel size="sm">Close</DialogCancel>
        </div>
        {open &&
          (missing ? (
            <div className="overflow-auto p-4">
              <Alert>
                <AlertTitle>This version is no longer available.</AlertTitle>
              </Alert>
            </div>
          ) : (
            <VersionPdfBody
              key={`${request.version.collectionId}/${request.version.versionId}`}
              heading={heading}
              {...request}
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}
