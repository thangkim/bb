import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const SLACK_LINK = /^https:\/\/[a-z0-9-]+\.slack\.com\/archives\/\S+$/iu;

export const slackImportRpcContract = defineRpcContract({
  importSlackTask: {
    input: z
      .object({
        projectId: z.string().min(1),
        url: z.string().regex(SLACK_LINK),
      })
      .strict(),
    output: z.discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), taskKey: z.string() }).strict(),
      z.object({ ok: z.literal(false), message: z.string() }).strict(),
    ]),
  },
});
export type SlackImportRpcContract = typeof slackImportRpcContract;
