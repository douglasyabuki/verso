import { connection } from "next/server";

import { serveReviewPage } from "@/lib/account/public-review";

/** List the files of one shared review. HEAD is answered from the same handler. */
export async function GET(
  _request: Request,
  context: RouteContext<"/review/[token]">,
): Promise<Response> {
  await connection();
  return serveReviewPage((await context.params).token);
}
