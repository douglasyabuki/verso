import { connection } from "next/server";

import { serveSharedVersionPdf } from "@/lib/account/public-pdf";

/** Serve one shared version PDF; its bytes never change while the share exists. */
export async function GET(
  _request: Request,
  context: RouteContext<"/pdf/v/[token]">,
): Promise<Response> {
  await connection();
  const { token } = await context.params;
  return serveSharedVersionPdf(token);
}
