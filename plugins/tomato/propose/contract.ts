import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const proposeRpcContract = defineRpcContract({
  proposeThreadTask: {
    input: z.object({ threadId: z.string().startsWith("thr_") }).strict(),
    output: z
      .object({ status: z.enum(["tracked", "asked", "no-projects"]) })
      .strict(),
  },
});
export type ProposeRpcContract = typeof proposeRpcContract;
