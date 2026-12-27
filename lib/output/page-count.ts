/** Read the actual page count without letting PDF inspection hold downloads indefinitely.
 * @param bytes Compiled PDF bytes, copied before PDF.js transfers them to its worker.
 * @returns Page count; throws on a parsing failure or after ten seconds, with resources destroyed.
 * @example await readPageCount(output.bytes)
 */
export async function readPageCount(bytes: Uint8Array): Promise<number> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/compiler/pdf.worker.mjs";
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pdf = await Promise.race([
      task.promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("PDF inspection timed out")),
          10_000,
        );
      }),
    ]);
    return pdf.numPages;
  } finally {
    clearTimeout(timer);
    await task.destroy();
  }
}
