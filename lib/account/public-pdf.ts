import "server-only";

import { accountsEnabled } from "@/lib/account/auth";
import { readPublicPdf } from "@/lib/account/release-repository";
import {
  readSharedVersionPdf,
  recordSharedVersionView,
} from "@/lib/account/version-share-repository";

/** Headers of every anonymous response: never cached, indexed or referred. */
export const PUBLIC_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};

/** Shape of an unguessable 256-bit link token. */
export const PUBLIC_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Plain anonymous status response. */
export const publicText = (status: number, body: string | null) =>
  new Response(body, {
    status,
    headers: { ...PUBLIC_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });

/** Serve one public PDF. Unknown, revoked, deleted, and malformed URLs share one
 * 404 so responses never reveal whether a link exists. Responses are never
 * cached, so revocation applies on the next request.
 * @param valid Whether the URL is well formed.
 * @param read Single statement that retrieves the PDF.
 * @param headOnly Whether to return only headers for a HEAD request.
 * @returns {Promise<Response>} Inline PDF, 404, or 503 when storage is unavailable.
 * @example await servePdf(valid, read)
 */
async function servePdf(
  valid: boolean,
  read: () => Promise<{
    pdf: Uint8Array;
    pdfSha256: string;
    fileName: string;
  } | null>,
  headOnly = false,
): Promise<Response> {
  const notFound = () => publicText(404, headOnly ? null : "Not found.");
  if (!accountsEnabled() || !valid) return notFound();
  let found: Awaited<ReturnType<typeof read>>;
  try {
    found = await read();
  } catch {
    return publicText(503, headOnly ? null : "Temporarily unavailable.");
  }
  if (!found) return notFound();
  return new Response(
    headOnly ? null : new Blob([Uint8Array.from(found.pdf)]),
    {
      headers: {
        ...PUBLIC_HEADERS,
        "Content-Type": "application/pdf",
        "Content-Length": String(found.pdf.byteLength),
        "Content-Disposition": `inline; filename="${found.fileName}"; filename*=UTF-8''${encodeURIComponent(found.fileName)}`,
        ETag: `"${found.pdfSha256}"`,
      },
    },
  );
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
    PUBLIC_TOKEN.test(token) &&
      (number === undefined || /^[1-9]\d{0,8}$/.test(number)),
    () =>
      readPublicPdf(token, number === undefined ? undefined : Number(number)),
  );
}

/** Serve one shared version PDF anonymously with its original bytes.
 * The file name is generic, so the version's date and history stay private.
 * @param token Share token from the URL.
 * @param method GET counts a view. HEAD reads the PDF headers.
 * @returns {Promise<Response>} Inline `resume.pdf` or its headers, 404, or 503.
 * @example return serveSharedVersionPdf(token, "GET")
 */
export function serveSharedVersionPdf(
  token: string,
  method: "GET" | "HEAD",
): Promise<Response> {
  const read =
    method === "GET" ? recordSharedVersionView : readSharedVersionPdf;
  return servePdf(
    PUBLIC_TOKEN.test(token),
    async () => {
      const shared = await read(token);
      return shared && { ...shared, fileName: "resume.pdf" };
    },
    method === "HEAD",
  );
}
