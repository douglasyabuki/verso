import { parsePortable } from "@/lib/career/model";
import type {
  PortableTransferEntry,
  PortableTransferMessage,
} from "@/lib/career/portable-import";
import { BACKUP_FORMAT, parseBackup } from "@/lib/career/version-backup";
import { CAREER_TEMPLATE } from "@/types-and-constants/career";
import {
  type IncomingVersion,
  VERSION_BACKUP_BYTES,
} from "@/types-and-constants/versions";

/** Send bounded object/string batches so a capacity import cannot require one huge main-thread clone.
 * @param value Validated portable envelope.
 * @param versions Decoded versions of a Backup with versions, sent as Blobs with completion.
 * @returns No value; emits construction instructions followed by completion.
 * @example transfer(parsePortable(source, "workspace"))
 */
function transfer(value: unknown, versions?: IncomingVersion[]): void {
  const stack: { path: (string | number)[]; value: unknown }[] = [
    { path: [], value },
  ];
  let batch: PortableTransferEntry[] = [];
  let units = 0;
  const send = () => {
    self.postMessage({ entries: batch } satisfies PortableTransferMessage);
    batch = [];
    units = 0;
  };
  const push = (entry: PortableTransferEntry) => {
    batch.push(entry);
    units += typeof entry.value === "string" ? entry.value.length : 1;
    if (units >= 32_768 || batch.length >= 128) send();
  };
  while (stack.length) {
    const { path, value } = stack.pop()!;
    if (value !== null && typeof value === "object") {
      push({ path, kind: Array.isArray(value) ? "array" : "object" });
      const keys = Object.keys(value);
      for (let i = keys.length - 1; i >= 0; i--) {
        const key = keys[i];
        stack.push({
          path: [...path, Array.isArray(value) ? Number(key) : key],
          value: (value as Record<string, unknown>)[key],
        });
      }
    } else if (typeof value === "string" && value.length > 32_768) {
      for (let i = 0; i < value.length; i += 32_768)
        push({
          path,
          kind: i ? "append" : "value",
          value: value.slice(i, i + 32_768),
        });
    } else push({ path, kind: "value", value });
  }
  if (batch.length) send();
  self.postMessage({
    done: true,
    ...(versions ? { versions } : {}),
  } satisfies PortableTransferMessage);
}

/** Validate a workspace file of either supported format.
 * @param file Selected file.
 * @param source Its text.
 * @returns No value; transfers the validated envelope. Throws on rejection.
 * @example await workspace(file, source)
 */
async function workspace(file: File, source: string): Promise<void> {
  if (file.size > VERSION_BACKUP_BYTES)
    throw new Error("Import exceeds its byte limit.");
  const value: unknown = JSON.parse(source);
  const format =
    value && typeof value === "object" && "format" in value
      ? value.format
      : undefined;
  // Schema-2 files keep their own parser and 4-MiB ceiling.
  if (format !== BACKUP_FORMAT) {
    transfer(parsePortable(source, "workspace"));
    return;
  }
  const template = (value as { template?: unknown }).template;
  if (template !== CAREER_TEMPLATE)
    throw new Error(
      `This file uses an unsupported format${template ? ` (${String(template)})` : ""}. This release imports ${CAREER_TEMPLATE} files only. Nothing was imported.`,
    );
  const { versions, ...envelope } = await parseBackup(value, file.size);
  transfer(
    envelope,
    versions.map(({ metadata, snapshot, pdf }) => ({
      metadata,
      snapshot,
      pdf: new Blob([Uint8Array.from(pdf)], { type: "application/pdf" }),
    })),
  );
}

// Validation stays off the editing thread. The owner terminates this worker
// after success, error, cancellation, or unmount.
self.onmessage = (
  event: MessageEvent<{ file: File; kind: "workspace" | "recovery" }>,
) => {
  void event.data.file
    .text()
    .then((source) =>
      event.data.kind === "workspace"
        ? workspace(event.data.file, source)
        : transfer(parsePortable(source, event.data.kind)),
    )
    .catch((error) => self.postMessage({ error: String(error) }));
};
