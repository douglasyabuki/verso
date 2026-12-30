"use client";

import { cn } from "cn";
import { CloudUpload } from "lucide-react";
import { type DragEvent, useEffect, useId, useState } from "react";

import {
  checkFiles,
  type FileRestrictions,
  rejectsDrag,
} from "@/lib/file-selection";

const hasFiles = (transfer: DataTransfer | null) =>
  Boolean(transfer?.types.includes("Files"));

/** Let people drop files or browse for them, and check them before use.
 * The native input covers the zone, so labels, keyboards, and mobile pickers work as usual.
 * @param props Input ID for its label, limits, visible hint, and the handler for files that pass. `size="sm"` is a one-row layout.
 * @returns The dropzone and messages about rejected files. Reading and progress belong to the consumer.
 * @example <FileDropzone id="backup" accept=".json" maxBytes={limit} hint="JSON · Up to 4 MiB" onSelect={([file]) => read(file)} />
 */
export function FileDropzone({
  id,
  accept,
  maxBytes,
  multiple = false,
  maxFiles,
  disabled = false,
  invalid = false,
  size = "default",
  hint,
  describedBy,
  className,
  onSelect,
}: Omit<FileRestrictions, "maxFiles"> & {
  id: string;
  /** Accept several files per selection; otherwise exactly one. */
  multiple?: boolean;
  /** Most files per selection when `multiple` is set. */
  maxFiles?: number;
  disabled?: boolean;
  /** The consumer reports a problem with the chosen file. */
  invalid?: boolean;
  size?: "default" | "sm";
  /** Accepted formats and size limit, shown before selection. */
  hint: string;
  /** IDs of further text that describes the input. */
  describedBy?: string;
  className?: string;
  /** Receives at least one file; every file meets the limits. */
  onSelect: (files: File[]) => void;
}) {
  const messageId = useId();
  const [drag, setDrag] = useState<"accept" | "reject" | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const limits = { accept, maxBytes, maxFiles: multiple ? maxFiles : 1 };

  // A near miss would otherwise replace the page with the dropped file.
  useEffect(() => {
    const ignore = (event: globalThis.DragEvent) => {
      if (event.defaultPrevented || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "none";
    };
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

  const choose = (files: File[]) => {
    if (!files.length) return;
    const result = checkFiles(files, limits);
    setErrors(result.errors);
    if (result.accepted.length) onSelect(result.accepted);
  };
  const dragOver = (event: DragEvent) => {
    if (disabled || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    const items = [...event.dataTransfer.items].filter(
      ({ kind }) => kind === "file",
    );
    const rejected = rejectsDrag(items, limits);
    event.dataTransfer.dropEffect = "copy";
    setDrag(rejected ? "reject" : "accept");
  };

  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-2", className)}>
      <div
        data-slot="file-dropzone"
        data-size={size}
        data-state={disabled ? "disabled" : (drag ?? "idle")}
        className="group/dropzone relative flex w-full items-center justify-center gap-3 rounded-lg border border-dashed border-input bg-muted/40 text-sm transition-colors has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-aria-invalid:border-destructive data-[size=default]:flex-col data-[size=default]:p-5 data-[size=default]:text-center data-[size=sm]:justify-start data-[size=sm]:p-3 data-[state=accept]:border-primary data-[state=accept]:bg-accent data-[state=disabled]:opacity-50 data-[state=idle]:hover:bg-muted data-[state=reject]:border-destructive data-[state=reject]:bg-destructive/10 motion-reduce:transition-none"
        onDragOver={dragOver}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDrag(null);
        }}
        onDrop={(event) => {
          if (disabled || !hasFiles(event.dataTransfer)) return;
          event.preventDefault();
          setDrag(null);
          choose([...event.dataTransfer.files]);
        }}
      >
        <input
          id={id}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          // An empty title hides the browser's "No file chosen" tooltip.
          title=""
          aria-invalid={invalid || errors.length > 0 || undefined}
          aria-describedby={[
            `${messageId}-hint`,
            errors.length > 0 && `${messageId}-errors`,
            describedBy,
          ]
            .filter(Boolean)
            .join(" ")}
          className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:pointer-events-none"
          onChange={({ currentTarget }) => {
            const files = [...(currentTarget.files ?? [])];
            // Clearing the input lets the same corrected file be chosen again.
            currentTarget.value = "";
            choose(files);
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none flex size-9 shrink-0 items-center justify-center rounded-lg border bg-card group-data-[state=accept]/dropzone:text-primary group-data-[state=reject]/dropzone:text-destructive"
        >
          <CloudUpload className="size-4" />
        </span>
        <span className="pointer-events-none flex min-w-0 flex-col gap-0.5">
          <span>
            {drag === "accept" ? (
              <span className="font-medium text-primary">
                {multiple ? "Drop the files here" : "Drop the file here"}
              </span>
            ) : drag === "reject" ? (
              <span className="font-medium text-destructive">
                {multiple
                  ? "Some of these files can’t be used here"
                  : "Only one supported file can be used here"}
              </span>
            ) : (
              <>
                <span className="font-medium text-primary">
                  {multiple ? "Choose files" : "Choose a file"}
                </span>
                <span className="pointer-coarse:hidden"> or drag and drop</span>
              </>
            )}
          </span>
          <span
            id={`${messageId}-hint`}
            className="text-xs text-muted-foreground"
          >
            {hint}
          </span>
        </span>
      </div>
      {errors.length > 0 && (
        <div
          id={`${messageId}-errors`}
          role="alert"
          className="flex flex-col gap-1 text-sm wrap-anywhere text-destructive"
        >
          {errors.map((error, index) => (
            <p key={index}>{error}</p>
          ))}
        </div>
      )}
    </div>
  );
}
