import "server-only";

import { z } from "zod";

import { careerShareSelectionSchema } from "@/lib/career/career-share";
import { careerIdSchema } from "@/lib/career/model";
import type { CareerShareRequest } from "@/types-and-constants/agent-review";

const count = z.int().nonnegative();

/** Strict body of one Career details share. */
export const careerShareRequestSchema: z.ZodType<CareerShareRequest> =
  z.strictObject({
    operationId: z.uuid(),
    appId: z.string().min(1).max(200),
    collectionId: z.uuid(),
    workspaceId: careerIdSchema,
    generation: count,
    revision: count,
    handoffId: careerIdSchema,
    selection: careerShareSelectionSchema,
    detailsSha256: z.string().regex(/^[a-f0-9]{64}$/),
  });
