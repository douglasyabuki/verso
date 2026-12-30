import { timingSafeEqual } from "node:crypto";

import { accountsEnabled } from "@/lib/account/auth";
import { purgeExpired } from "@/lib/account/review-link-cleanup";
import { sha256 } from "@/lib/account/review-package";

/** Delete expired reviews, links, and connector data. A Vercel schedule calls it
 * daily with the deployment's `CRON_SECRET`; other callers learn nothing. */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (
    !secret ||
    !accountsEnabled() ||
    !timingSafeEqual(
      Buffer.from(sha256(given)),
      Buffer.from(sha256(`Bearer ${secret}`)),
    )
  )
    return new Response(null, { status: 404 });
  return Response.json(await purgeExpired(new Date()), {
    headers: { "Cache-Control": "no-store" },
  });
}
