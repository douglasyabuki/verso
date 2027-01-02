import { randomUUID } from "node:crypto";

import { createMcpHandler } from "@modelcontextprotocol/server";

import type { AgentCaller } from "@/lib/account/agent-access";
import { loadAccountWorkspace } from "@/lib/account/workspace-repository";
import { createReviewServer } from "@/lib/agent-review/mcp";
import {
  type CareerShareSelection,
  defaultShareSelection,
  exportCareerDetails,
} from "@/lib/career/career-share";
import { canonicalJson, sha256Hex } from "@/lib/career/output";
import type { CareerShareRequest } from "@/types-and-constants/agent-review";

/** Prepare a share exactly as the Career details dialog would.
 * @param caller App that receives it.
 * @param selection Changes to the default sharing choice.
 * @param handoffId Handoff the share belongs to.
 * @returns {Promise<CareerShareRequest>} Request for the owner's current workspace.
 * @example await sendCareerShare("owner", await prepareShare(caller))
 */
export async function prepareShare(
  { userId, consentId }: AgentCaller,
  selection: Partial<CareerShareSelection> = {},
  handoffId = `h-${randomUUID()}`,
): Promise<CareerShareRequest> {
  const { document, workspaceId, revision, generation, collectionId } =
    (await loadAccountWorkspace(userId))!;
  const chosen = { ...defaultShareSelection(document), ...selection };
  const details = exportCareerDetails(
    document,
    { handoffId, workspaceId, revision },
    chosen,
  );
  return {
    operationId: randomUUID(),
    appId: consentId,
    collectionId: collectionId!,
    workspaceId,
    generation,
    revision,
    handoffId,
    selection: chosen,
    detailsSha256: await sha256Hex(canonicalJson(details)),
  };
}

/** Call one connector tool for an already authorized app.
 * @param caller Verified identity.
 * @param name Tool name.
 * @param args Tool arguments.
 * @returns Whether the tool refused, and every text it returned.
 * @example const { text } = await callTool(caller, "list_career_shares")
 */
export async function callTool(
  caller: AgentCaller,
  name: string,
  args: object = {},
): Promise<{ refused: boolean; text: string[] }> {
  const response = await createMcpHandler(() =>
    createReviewServer(caller),
  ).fetch(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
  );
  const body = await response.text();
  const json = body.startsWith("{") ? body : body.match(/^data: (\{.*)$/m)![1];
  const { result } = JSON.parse(json) as {
    result: { isError?: boolean; content: { text: string }[] };
  };
  return {
    refused: result.isError === true,
    text: result.content.map((item) => item.text),
  };
}
