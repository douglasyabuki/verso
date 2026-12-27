import { connection } from "next/server";

import { serveReviewFile } from "@/lib/account/public-review";

/** Serve the shared review JSON. */
export async function GET(
  _request: Request,
  context: RouteContext<"/review/[token]/review.json">,
): Promise<Response> {
  await connection();
  return serveReviewFile((await context.params).token, "review");
}
