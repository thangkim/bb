import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { Priority } from "./blocks.js";

const execFileAsync = promisify(execFile);

export type RunBb = (args: string[]) => Promise<string>;

const projectListSchema = z.object({
  projects: z.array(
    z.object({
      prefix: z.string(),
      priority: z.enum(["urgent", "high", "medium", "low", "none"]),
    }),
  ),
});

const projectThreadsSchema = z.object({
  projectThreads: z.array(z.object({ threadId: z.string() })),
});

export function tomatoPriority(
  priority: "urgent" | "high" | "medium" | "low" | "none",
): Priority {
  if (priority === "urgent") return "P1";
  if (priority === "high") return "P2";
  return "other";
}

export const runBb: RunBb = async (args) => {
  const { stdout } = await execFileAsync("bb", args, {
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
};

export async function loadThreadPriorities(
  run: RunBb = runBb,
): Promise<Map<string, Priority>> {
  const list = projectListSchema.parse(
    JSON.parse(await run(["tomato", "project", "list", "--json"])),
  );
  const result = new Map<string, Priority>();
  for (const project of list.projects) {
    const priority = tomatoPriority(project.priority);
    if (priority === "other") continue;
    const threads = projectThreadsSchema.parse(
      JSON.parse(
        await run(["tomato", "project", "threads", project.prefix, "--json"]),
      ),
    );
    for (const { threadId } of threads.projectThreads) {
      const current = result.get(threadId);
      if (current === "P1") continue;
      result.set(threadId, priority);
    }
  }
  return result;
}
