import { connection } from "next/server";

import { getAuth, reviewConnectorEnabled } from "@/lib/account/auth";

/** Serve the public OAuth metadata that agents read before connecting. Better Auth
 * answers the authorization-server and protected-resource paths and returns 404 otherwise. */
export async function GET(request: Request): Promise<Response> {
  await connection();
  return reviewConnectorEnabled()
    ? getAuth().handler(request)
    : new Response(null, { status: 404 });
}
