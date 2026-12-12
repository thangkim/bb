import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { Priority } from "./blocks.js";

const execFileAsync = promisify(execFile);

export type RunBb = (args: string[]) => Promise<string>;

const priorityEnum = z.enum(["urgent", "high", "medium", "low", "none"]);

const projectListSchema = z.object({
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), priority: priorityEnum }),
  ),
});

const linksSchema = z.object({
  tasks: z.array(z.object({ projectId: z.string(), title: z.string() })),
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), priority: priorityEnum }),
  ),
});

export interface TomatoProject {
  name: string;
  priority: Priority;
}

export interface TomatoLink {
  project: string;
  task: string | null;
  priority: Priority;
}

export function tomatoPriority(
  priority: "urgent" | "high" | "medium" | "low" | "none",
): Priority {
  if (priority === "urgent") return "P1";
  if (priority === "high") return "P2";
  return "other";
}

export const runBb: RunBb = async (args) => {
  const { stdout } = await execFileAsync(process.env.BB_CLI ?? "bb", args, {
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
};

const RANK: Record<Priority, number> = { P1: 0, P2: 1, other: 2 };

export async function loadProjectIndex(
  run: RunBb = runBb,
): Promise<Map<string, TomatoProject>> {
  const list = projectListSchema.parse(
    JSON.parse(await run(["tomato", "project", "list", "--json"])),
  );
  return new Map(
    list.projects.map((project) => [
      project.id,
      { name: project.name, priority: tomatoPriority(project.priority) },
    ]),
  );
}

export async function resolveThreadLink(
  threadId: string,
  projects: ReadonlyMap<string, TomatoProject>,
  run: RunBb = runBb,
): Promise<TomatoLink | null> {
  const links = linksSchema.parse(
    JSON.parse(await run(["tomato", "links", "--thread", threadId, "--json"])),
  );
  const candidates = new Map<string, TomatoLink>();
  for (const project of links.projects) {
    candidates.set(project.id, {
      project: project.name,
      task: null,
      priority: tomatoPriority(project.priority),
    });
  }
  for (const task of links.tasks) {
    const project = projects.get(task.projectId);
    if (project === undefined) continue;
    const existing = candidates.get(task.projectId);
    candidates.set(task.projectId, {
      project: project.name,
      task: existing?.task ?? task.title,
      priority: project.priority,
    });
  }
  let best: TomatoLink | null = null;
  for (const link of candidates.values()) {
    if (best === null || RANK[link.priority] < RANK[best.priority]) best = link;
  }
  return best;
}
