import { z } from "zod";

/** Turn a thrown value into text for people, without error class names or serialized validation details.
 * @param error Unknown thrown value.
 * @returns {string} Each distinct validation message on its own line for a schema failure; otherwise the error's message, or the value as text when it has none.
 * @example errorMessage(new Error("Storage is full.")) // "Storage is full."
 */
export function errorMessage(error: unknown): string {
  if (error instanceof z.ZodError)
    return [...new Set(error.issues.map((issue) => issue.message))].join("\n");
  return (error instanceof Error && error.message) || String(error);
}
