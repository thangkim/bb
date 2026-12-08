import {
  PluginCliError,
  cliCommand,
  defineCli,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import type { ThreadUsage } from "./contract.js";
import { formatThreadUsage } from "./format.js";

export function registerTokensCli(
  bb: BbPluginApi,
  usageFor: (threadId: string) => Promise<ThreadUsage>,
): void {
  bb.cli.register(
    defineCli({
      name: "tokens",
      summary: "Show input and output tokens per turn and per thread",
      description:
        "Usage is recorded as each turn finishes. Turns that finished before this plugin was installed appear as one earlier row.",
      commands: {
        show: cliCommand({
          summary: "Show per-turn and cumulative tokens for a thread",
          positionals: [
            {
              name: "thread-id",
              description: "Thread id; defaults to the calling thread",
            },
          ],
          options: {
            json: {
              type: "boolean",
              description: "Emit machine-readable JSON",
            },
          },
          async run(input, ctx) {
            const threadId = input.positionals["thread-id"] ?? ctx.threadId;
            if (threadId === undefined) {
              throw new PluginCliError("Pass a thread id outside a BB thread", {
                code: "missing_thread",
              });
            }
            const view = await usageFor(threadId);
            return {
              exitCode: 0,
              stdout: input.options.json
                ? `${JSON.stringify(view)}\n`
                : `${formatThreadUsage(view)}\n`,
            };
          },
        }),
      },
    }),
  );
}
