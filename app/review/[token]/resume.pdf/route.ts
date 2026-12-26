import { connection } from "next/server";

import { serveReviewFile } from "@/lib/account/public-review";

/** Serve the shared resume PDF. */
export async function GET(
  _request: Request,
  context: RouteContext<"/review/[token]/resume.pdf">,
): Promise<Response> {
  await connection();
  return serveReviewFile((await context.params).token, "pdf");
}
