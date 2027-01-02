/** Return text to the agent.
 * @param text Tool result.
 * @returns MCP content.
 * @example reply("No review is waiting.")
 */
export const reply = (text: string) => ({
  content: [{ type: "text" as const, text }],
});

/** Return a message the agent can act on instead of a protocol error.
 * @param text What went wrong and what to do next.
 * @returns MCP content marked as an error.
 * @example refuse("This review has 4 parts.")
 */
export const refuse = (text: string) => ({ isError: true, ...reply(text) });
