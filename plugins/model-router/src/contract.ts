import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { thresholdsSchema } from "./rules.js";
import { tierSchema, tierTableSchema } from "./tiers.js";

export const CONFIGURATION_CHANGED_CHANNEL = "configuration-changed";
export const MAX_EXCLUDED_MODELS = 512;
export const MAX_ROUTE_TEXT_LENGTH = 200_000;

export const routedSelectionSchema = z
  .object({
    providerId: z.string(),
    model: z.string(),
    reasoningLevel: z.string(),
    displayName: z.string(),
    providerDisplayName: z.string(),
  })
  .strict();

const tieredSelectionSchema = z
  .object({ tier: tierSchema, selection: routedSelectionSchema })
  .strict();

export const resolutionSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      requestedTier: tierSchema,
      tier: tierSchema,
      selection: routedSelectionSchema,
      notes: z.array(z.string()),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      requestedTier: tierSchema,
      message: z.string(),
      handoff: tieredSelectionSchema.nullable(),
      fallback: tieredSelectionSchema.nullable(),
      notes: z.array(z.string()),
    })
    .strict(),
]);

export const classificationSchema = z
  .object({
    tier: tierSchema,
    reasons: z.array(z.string()),
    overridden: z.boolean(),
    text: z.string(),
  })
  .strict();

export const routeResultSchema = z
  .object({
    classification: classificationSchema,
    resolution: resolutionSchema,
  })
  .strict();
export type RouteResult = z.infer<typeof routeResultSchema>;

export const modelKeySchema = z.string().min(3).max(400).regex(/^[^/]+\/.+$/);

export const configurationViewSchema = z
  .object({
    providers: z.array(
      z
        .object({
          providerId: z.string(),
          displayName: z.string(),
          available: z.boolean(),
          loadError: z.string().nullable(),
          models: z.array(
            z
              .object({
                key: z.string(),
                model: z.string(),
                displayName: z.string(),
                included: z.boolean(),
                tiers: z.array(tierSchema),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
    tiers: tierTableSchema,
    thresholds: thresholdsSchema,
    excludedModels: z.array(z.string()),
  })
  .strict();
export type ConfigurationView = z.infer<typeof configurationViewSchema>;

export const submissionDataSchema = z
  .object({
    route: z
      .object({
        requestedTier: tierSchema,
        tier: tierSchema,
        providerId: z.string(),
        model: z.string(),
        reasoningLevel: z.string(),
        reasons: z.array(z.string()).max(16),
        overridden: z.boolean(),
      })
      .strict(),
  })
  .strict();
export type SubmissionData = z.infer<typeof submissionDataSchema>;

export const modelRouterRpcContract = defineRpcContract({
  getConfiguration: {
    input: z.null(),
    output: configurationViewSchema,
  },
  setExcludedModels: {
    input: z
      .object({
        excludedModels: z.array(modelKeySchema).max(MAX_EXCLUDED_MODELS),
      })
      .strict(),
    output: configurationViewSchema,
  },
  route: {
    input: z
      .object({
        text: z.string().max(MAX_ROUTE_TEXT_LENGTH),
        planMode: z.boolean(),
        projectMention: z.boolean(),
        threadId: z.string().min(1).nullable(),
      })
      .strict(),
    output: routeResultSchema,
  },
});
