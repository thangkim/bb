import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import type { CalendarBlock } from "./blocks.js";

const run = promisify(execFile);

const MAX_TITLE_LENGTH = 40;
const FALLBACK_TOPICS = 3;
const EMPTY_TOPIC_TITLE = "Agent work";
const NOISE_PREFIXES = ["replying to this earlier message", "## page feedback"];

export function cleanTopics(topics: readonly string[]): string[] {
  return topics
    .map((topic) => topic.replace(/\s+/gu, " ").trim())
    .filter(
      (topic) =>
        topic !== "" &&
        !NOISE_PREFIXES.some((prefix) => topic.toLowerCase().startsWith(prefix)),
    );
}

export function fallbackTitle(topics: readonly string[]): string {
  return cleanTopics(topics)
    .slice(0, FALLBACK_TOPICS)
    .map((topic) =>
      topic.length > MAX_TITLE_LENGTH
        ? `${topic.slice(0, MAX_TITLE_LENGTH - 1)}…`
        : topic,
    )
    .join(", ");
}

export function titleCacheKey(topics: readonly string[]): string {
  return createHash("sha256")
    .update(cleanTopics(topics).join("\n"))
    .digest("hex")
    .slice(0, 32);
}

export function buildTitlePrompt(topics: readonly string[]): string {
  return [
    "Write a calendar event title for one block of work.",
    "Rules: 2 to 4 short topics, each at most 4 words, joined by commas.",
    "Drop noise and keep the most important topic first.",
    "Reply with the title only, on one line, no quotes.",
    "",
    "Thread titles:",
    ...cleanTopics(topics).map((topic) => `- ${topic}`),
  ].join("\n");
}

export function parseModelTitle(output: string): string | null {
  const line = output
    .split("\n")
    .map((value) => value.trim())
    .find((value) => value !== "");
  if (line === undefined) return null;
  const stripped = line.replace(/^["'`]+|["'`]+$/gu, "");
  return stripped === "" || stripped.length > 120 ? null : stripped;
}

export type TitleModel = (prompt: string, signal?: AbortSignal) => Promise<string>;

export const askHaiku: TitleModel = async (prompt, signal) => {
  const { stdout } = await run(
    "claude",
    ["-p", prompt, "--model", "haiku", "--tools", ""],
    { signal, timeout: 60_000, maxBuffer: 1024 * 1024 },
  );
  return stdout;
};

export interface TitleCache {
  get(key: string): Promise<string | null>;
  set(key: string, title: string): Promise<void>;
}

export async function titleForBlock(
  block: Pick<CalendarBlock, "topics" | "labels">,
  model: TitleModel,
  cache: TitleCache,
  signal?: AbortSignal,
): Promise<string> {
  let threadTitle = "";
  if (block.topics.length > 0 && cleanTopics(block.topics).length === 0) {
    threadTitle = EMPTY_TOPIC_TITLE;
  } else if (cleanTopics(block.topics).length > 0) {
    const key = titleCacheKey(block.topics);
    const cached = await cache.get(key);
    if (cached !== null) {
      threadTitle = cached;
    } else {
      try {
        const parsed = parseModelTitle(
          await model(buildTitlePrompt(block.topics), signal),
        );
        if (parsed !== null) {
          threadTitle = parsed;
          await cache.set(key, parsed);
        }
      } catch {
        threadTitle = "";
      }
      if (threadTitle === "") threadTitle = fallbackTitle(block.topics);
    }
  }
  return [threadTitle, ...block.labels].filter((part) => part !== "").join(", ");
}
