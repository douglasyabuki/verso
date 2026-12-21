import { connection } from "next/server";

import { serveSharedVersionPdf } from "@/lib/account/public-pdf";

/** Serve one shared version PDF and count the view. */
export async function GET(
  _request: Request,
  context: RouteContext<"/pdf/v/[token]">,
): Promise<Response> {
  await connection();
  const { token } = await context.params;
  return serveSharedVersionPdf(token, "GET");
}

/** Serve the headers of a shared version PDF. */
export async function HEAD(
  _request: Request,
  context: RouteContext<"/pdf/v/[token]">,
): Promise<Response> {
  await connection();
  const { token } = await context.params;
  return serveSharedVersionPdf(token, "HEAD");
}
