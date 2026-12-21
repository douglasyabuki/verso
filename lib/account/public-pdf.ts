import "server-only";

import { accountsEnabled } from "@/lib/account/auth";
import { readPublicPdf } from "@/lib/account/release-repository";
import { readSharedVersionPdf } from "@/lib/account/version-share-repository";

const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const text = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });

const notFound = () => text(404, "Not found.");

/** Serve one public PDF. Unknown, revoked, deleted, and malformed URLs share one
 * 404 so responses never reveal whether a link exists. Responses are never
 * cached, so revocation applies on the next request.
 * @param valid Whether the URL is well formed.
 * @param read Single-query lookup.
 * @returns {Promise<Response>} Inline PDF, 404, or 503 when storage is unavailable.
 */
async function servePdf(
  valid: boolean,
  read: () => Promise<{
    pdf: Uint8Array;
    pdfSha256: string;
    fileName: string;
  } | null>,
): Promise<Response> {
  if (!accountsEnabled() || !valid) return notFound();
  let found: Awaited<ReturnType<typeof read>>;
  try {
    found = await read();
  } catch {
    return text(503, "Temporarily unavailable.");
  }
  if (!found) return notFound();
  return new Response(new Blob([Uint8Array.from(found.pdf)]), {
    headers: {
      ...HEADERS,
      "Content-Type": "application/pdf",
      "Content-Length": String(found.pdf.byteLength),
      "Content-Disposition": `inline; filename="${found.fileName}"; filename*=UTF-8''${encodeURIComponent(found.fileName)}`,
      ETag: `"${found.pdfSha256}"`,
    },
  });
}

/** Serve one legacy public release anonymously.
 * @param token Link token from the URL.
 * @param number Pinned release number text, or undefined for the latest release.
 * @returns {Promise<Response>} Inline PDF with its release file name, or 404.
 * @example return servePublicPdf(token, "3")
 */
export function servePublicPdf(
  token: string,
  number?: string,
): Promise<Response> {
  return servePdf(
    TOKEN.test(token) &&
      (number === undefined || /^[1-9]\d{0,8}$/.test(number)),
    () =>
      readPublicPdf(token, number === undefined ? undefined : Number(number)),
  );
}

/** Serve one shared version PDF anonymously with its original bytes.
 * The file name is generic, so the version's date and history stay private.
 * @param token Share token from the URL.
 * @returns {Promise<Response>} Inline `resume.pdf`, or 404.
 * @example return serveSharedVersionPdf(token)
 */
export function serveSharedVersionPdf(token: string): Promise<Response> {
  return servePdf(TOKEN.test(token), async () => {
    const shared = await readSharedVersionPdf(token);
    return shared && { ...shared, fileName: "resume.pdf" };
  });
}
