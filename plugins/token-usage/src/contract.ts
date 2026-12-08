import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

const countSchema = z.number().int().nonnegative();

export const usageSchema = z
  .object({
    input: countSchema,
    output: countSchema,
    cached: countSchema,
    reasoning: countSchema,
  })
  .strict();
export type Usage = z.infer<typeof usageSchema>;

export const turnUsageSchema = z
  .object({
    turnId: z.string().min(1),
    seq: countSchema,
    at: countSchema,
    usage: usageSchema,
    contextWindow: countSchema.nullable(),
  })
  .strict();
export type TurnUsage = z.infer<typeof turnUsageSchema>;

export const threadUsageSchema = z
  .object({
    threadId: z.string().min(1),
    turns: z.array(turnUsageSchema),
    earlier: usageSchema.nullable(),
    total: usageSchema,
  })
  .strict();
export type ThreadUsage = z.infer<typeof threadUsageSchema>;

export const USAGE_CHANGED_CHANNEL = "usage.changed";

export const usageChangedSchema = z.object({ threadId: z.string().min(1) });

export const tokenUsageRpcContract = defineRpcContract({
  "usage.get": {
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: threadUsageSchema,
  },
});
