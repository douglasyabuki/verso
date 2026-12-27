import "server-only";

import { accountsEnabled } from "@/lib/account/auth";
import {
  PUBLIC_HEADERS,
  PUBLIC_TOKEN,
  publicText,
} from "@/lib/account/public-pdf";
import {
  readReviewFile,
  readReviewPackage,
} from "@/lib/account/review-link-repository";
import { RELEASE_ROUTES } from "@/types-and-constants/releases";

/** Answer one anonymous request for a review link. Unknown, expired, revoked and
 * malformed URLs share the public PDFs' 404, so they never reveal which applies.
 * @param token Link token from the URL.
 * @param read Single query for the requested resource.
 * @param respond Response for an active link.
 * @returns {Promise<Response>} The resource, 404, or 503 when storage is unavailable.
 * @example await serveReview(token, readReviewPackage, page)
 */
async function serveReview<T>(
  token: string,
  read: (token: string) => Promise<T | null>,
  respond: (found: T) => Response,
): Promise<Response> {
  if (!accountsEnabled() || !PUBLIC_TOKEN.test(token))
    return publicText(404, "Not found.");
  let found: T | null;
  try {
    found = await read(token);
  } catch {
    return publicText(503, "Temporarily unavailable.");
  }
  return found ? respond(found) : publicText(404, "Not found.");
}

/** Serve the script-free page that lists a review's files.
 * Every value on it is a number, digest, date or the validated token, so it
 * carries no resume content.
 * @param token Link token from the URL.
 * @returns {Promise<Response>} HTML with links to each file, or 404.
 * @example return serveReviewPage(token)
 */
export function serveReviewPage(token: string): Promise<Response> {
  return serveReview(token, readReviewPackage, (found) => {
    const file = (path: string, name: string, bytes: number, sha256: string) =>
      `<li><a href="${path}">${name}</a> (${bytes} bytes, SHA-256 ${sha256})</li>`;
    const expires = found.expiresAt.toISOString();
    const pdf =
      found.pdfBytes !== null && found.pdfSha256 !== null
        ? file(
            RELEASE_ROUTES.reviewPdf(token),
            "Resume PDF",
            found.pdfBytes,
            found.pdfSha256,
          )
        : "<li>No PDF is available. This review has JSON only.</li>";
    return new Response(
      `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Verso resume review</title>
</head>
<body>
<h1>Verso resume review</h1>
<p>Saved revision ${found.revision}. These files do not change. This link expires at <time datetime="${expires}">${expires}</time>, or earlier if its owner revokes it.</p>
<ul>
${file(RELEASE_ROUTES.reviewJson(token), "Review JSON", found.reviewBytes, found.reviewSha256)}
${pdf}
</ul>
</body>
</html>
`,
      {
        headers: {
          ...PUBLIC_HEADERS,
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        },
      },
    );
  });
}

/** Serve one file of a shared review with its original bytes.
 * @param token Link token from the URL.
 * @param part Requested file.
 * @returns {Promise<Response>} Inline `review.json` or `resume.pdf`, or 404 when the link ended or has no PDF.
 * @example return serveReviewFile(token, "pdf")
 */
export function serveReviewFile(
  token: string,
  part: "review" | "pdf",
): Promise<Response> {
  return serveReview(
    token,
    (value) => readReviewFile(value, part),
    ({ bytes, sha256 }) =>
      new Response(new Blob([Uint8Array.from(bytes)]), {
        headers: {
          ...PUBLIC_HEADERS,
          "Content-Type":
            part === "pdf"
              ? "application/pdf"
              : "application/json; charset=utf-8",
          "Content-Length": String(bytes.byteLength),
          "Content-Disposition": `inline; filename="${part === "pdf" ? "resume.pdf" : "review.json"}"`,
          ETag: `"${sha256}"`,
        },
      }),
  );
}
