/** Format a byte count for people: KiB below one MiB, so small PDFs never read as 0.0 MiB.
 * @param bytes Non-negative byte count.
 * @returns {string} Such as "512 B", "24 KiB" or "3.5 MiB".
 * @example fileSize(25_000) // "24 KiB"
 */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = Math.round(bytes / 1024);
  if (kib < 1024) return `${kib} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}
