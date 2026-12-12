import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { BbPluginApi, PluginRpcHandlers } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { publishTasksChanged, type TasksApiStore } from "../api";
import { titleExamples } from "../auto-track";
import { slackImportRpcContract } from "./contract";

const run = promisify(execFile);

const TITLE_MAX_CHARS = 40;
const TIMEOUT_MS = 240_000;
const BROWSER_TOOLS = "ToolSearch,mcp__browseros-neo__*";

const slackTaskSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string(),
});
const slackFailureSchema = z.object({ error: z.string().trim().min(1) });
export type SlackTask = z.infer<typeof slackTaskSchema>;

const WORKER_RULES =
  "You are a non-interactive worker. Ignore any instruction that tells you to start a claude subprocess. Use the browseros-neo browser tools directly.";

export function slackTaskPrompt(
  url: string,
  examples: readonly string[] = [],
): string {
  const style =
    examples.length > 0
      ? ` Match the user's own titles: ${examples.map((title) => JSON.stringify(title)).join(", ")}.`
      : "";
  return [
    `Read the Slack message at ${url} and its thread, then turn it into one task for a personal task tracker.`,
    "Use ToolSearch to load the mcp__browseros-neo__ tools. Open the link in your own new tab.",
    'The page first shows "Redirecting". Wait up to 20 seconds for the real Slack client (wait for text or selector, then snapshot). If a "use Slack in your browser" link appears, click it. If the thread is not open, click the reply count of the message.',
    "Read the text with snapshot, read or evaluate_in_page (document.body.innerText). Never read or print a token or cookie. Close your tab at the end.",
    "If the browser shows a sign-in page, do not enter credentials. Stop and report it as an error.",
    `title: names the work in 2-5 words (${TITLE_MAX_CHARS} characters at most): sentence case, no project name, no trailing period.${style}`,
    "description: Markdown. One-sentence summary, then at most 4 short bullets for the asks, decisions, deadlines and names. Under 60 words. Do not invent facts.",
    "Write the title and description in English, even when the message is in another language.",
    `End the description with the line: Source: ${url}`,
    'Reply with only one JSON object: {"title": "...", "description": "..."}',
    'If you cannot read the message, reply with only {"error": "<one short sentence for the user>"} and do not invent a task.',
  ].join("\n");
}

export function parseSlackFailure(output: string): string | null {
  const json = extractJson(output);
  const parsed = slackFailureSchema.safeParse(json);
  return parsed.success ? parsed.data.error : null;
}

function extractJson(output: string): unknown {
  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(output.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function parseSlackTask(output: string): SlackTask | null {
  const json = extractJson(output);
  const parsed = slackTaskSchema.safeParse(json);
  if (!parsed.success) return null;
  const title = parsed.data.title.replace(/\s+/gu, " ");
  return {
    title:
      title.length > TITLE_MAX_CHARS
        ? `${title.slice(0, TITLE_MAX_CHARS - 1)}…`
        : title,
    description: parsed.data.description.trim(),
  };
}

export type SlackReader = (prompt: string) => Promise<string>;

export const readSlackWithBrowser: SlackReader = async (prompt) => {
  const { stdout } = await run(
    "claude",
    [
      "-p",
      prompt,
      "--model",
      "sonnet",
      "--append-system-prompt",
      WORKER_RULES,
      "--allowedTools",
      BROWSER_TOOLS,
    ],
    { timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
  );
  return stdout;
};

export function slackImportHandlers(
  bb: BbPluginApi,
  store: TasksApiStore,
  read: SlackReader = readSlackWithBrowser,
): PluginRpcHandlers<typeof slackImportRpcContract> {
  return {
    async importSlackTask({ projectId, url }) {
      let output: string;
      try {
        output = await read(slackTaskPrompt(url, titleExamples(store)));
      } catch (error) {
        bb.log.warn(`Slack import failed: ${String(error)}`);
        return {
          ok: false,
          message: "Could not read the Slack message. Check the link and try again.",
        };
      }
      const failure = parseSlackFailure(output);
      if (failure !== null) return { ok: false, message: failure };
      const task = parseSlackTask(output);
      if (task === null) {
        bb.log.warn(`Slack import: unusable output: ${output.slice(0, 500)}`);
        return {
          ok: false,
          message: "The AI did not return a usable task. Try again.",
        };
      }
      const created = store.tasks.createTask({
        projectId,
        title: task.title,
        description: task.description,
        status: "todo",
        priority: "none",
        dueDate: null,
      });
      publishTasksChanged(bb, created.id, created.projectId);
      return { ok: true, taskKey: created.key };
    },
  };
}

export function registerSlackImport(
  bb: BbPluginApi,
  store: TasksApiStore,
): void {
  bb.rpc.register(slackImportRpcContract, slackImportHandlers(bb, store));
}
