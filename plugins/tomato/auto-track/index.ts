import type {
  BbPluginApi,
  PluginAgentConfigurationContext,
  PluginThreadEventPayloads,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import { registerHandlers, type TasksApiStore } from "../api";
import { readBrief } from "../brief/brief";
import { handlers as delegationHandlers } from "../delegate";
import { delegationRpcContract } from "../delegate/contract";
import { tasksRpcContract, type Project } from "../shared/contract";
import { isRecentlyUntracked, isUntrackedThread } from "../shared/untracked";
import {
  clearProvisional,
  getProvisional,
  setProvisional,
} from "./provisional";

export { getProvisional };

export const TRACK_THREAD_TOOL = "tomato_track_thread";

const TITLE_MAX_CHARS = 40;
const TITLE_MAX_WORDS = 6;
const PROJECT_LIMIT = 20;
const SUMMARY_MAX_CHARS = 90;
const EXAMPLE_LIMIT = 8;
const EXAMPLE_MAX_WORDS = 5;
const EXAMPLE_SCAN = 80;
const PLACEHOLDER_TITLE = "New thread";
const EAGER_DELAY_MS = 1500;
const CLOSED_STATUSES = new Set<Project["status"]>(["done", "canceled"]);

export function shouldAutoTrack(
  store: TasksApiStore,
  context: PluginAgentConfigurationContext,
): boolean {
  if (!isTrackableThread(store, context)) return false;
  return store.tasks.listProjectsByThreadId(context.thread.id).length === 0;
}

export function isTrackableThread(
  store: TasksApiStore,
  context: PluginAgentConfigurationContext,
): boolean {
  if (context.origin.kind !== null) return false;
  if (context.thread.parentThreadId !== null) return false;
  if (context.thread.sourceThreadId !== null) return false;
  if (isUntrackedThread(context.thread.id, context.pluginMetadata)) return false;
  const tasks = store.tasks.listTasksByThreadId(context.thread.id);
  if (tasks.length === 0) return true;
  return hasOpenProvisional(store, context.thread.id);
}

export function hasOpenProvisional(
  store: TasksApiStore,
  threadId: string,
): boolean {
  const entry = getProvisional(threadId);
  if (!entry || entry.offered) return false;
  const tasks = store.tasks.listTasksByThreadId(threadId);
  return tasks.length === 1 && tasks[0]?.id === entry.taskId;
}

export function markProvisionalOffered(threadId: string): void {
  const entry = getProvisional(threadId);
  if (entry) entry.offered = true;
}

export function projectTrackInstructions(
  projects: readonly Project[],
  examples: readonly string[],
): string {
  const names = projects
    .map(
      (project) =>
        `${project.prefix} ${JSON.stringify(oneLine(project.name, 60))}`,
    )
    .join(", ");
  const style =
    examples.length > 0
      ? ` Match the user's own titles: ${examples.map((title) => JSON.stringify(title)).join(", ")}.`
      : "";
  return [
    `This thread is attached to a Tomato project but has no task yet. Before you start on the user's first message, call ${TRACK_THREAD_TOOL} once with a task title based on that message.`,
    `Use the project this thread is attached to: ${names}.`,
    `The title names the work in 2-5 words (40 characters at most): sentence case, no project name, no trailing period.${style}`,
  ].join("\n");
}

export function candidateProjects(
  store: TasksApiStore,
  bbProjectId: string,
): Project[] {
  const open = store.tasks
    .listProjects()
    .filter((project) => !CLOSED_STATUSES.has(project.status));
  const linked = open.filter(
    (project) => project.linkedBbProjectId === bbProjectId,
  );
  const unlinked = open.filter((project) => project.linkedBbProjectId === null);
  return [...linked, ...unlinked].slice(0, PROJECT_LIMIT);
}

function oneLine(text: string, max: number): string {
  const flat = text
    .replace(/[#*_`>[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

function projectSummary(project: Project): string {
  const problem = readBrief(project.description).sections.problem;
  return oneLine(problem ?? project.description, SUMMARY_MAX_CHARS);
}

export function titleExamples(store: TasksApiStore): string[] {
  const examples: string[] = [];
  const seen = new Set<string>();
  for (const title of store.tasks.listRecentTaskTitles(EXAMPLE_SCAN)) {
    const trimmed = title.trim();
    const words = trimmed.split(/\s+/).length;
    if (words < 2 || words > EXAMPLE_MAX_WORDS) continue;
    if (/^\d/.test(trimmed)) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    examples.push(trimmed);
    if (examples.length === EXAMPLE_LIMIT) break;
  }
  return examples;
}

export function autoTrackInstructions(
  projects: readonly Project[],
  examples: readonly string[],
): string | null {
  if (projects.length === 0) return null;
  const list = projects
    .map((project) => {
      const summary = projectSummary(project);
      const name = JSON.stringify(oneLine(project.name, 60));
      return summary
        ? `- ${project.prefix} ${name}: ${summary}`
        : `- ${project.prefix} ${name}`;
    })
    .join("\n");
  const style =
    examples.length > 0
      ? ` Match the user's own titles: ${examples.map((title) => JSON.stringify(title)).join(", ")}.`
      : "";
  return [
    `This thread has a provisional Tomato task. Before you start on the user's first message, call ${TRACK_THREAD_TOOL} once with the project this work belongs to and a task title.`,
    `The title names the work in 2-5 words (40 characters at most): sentence case, no project name, no trailing period.${style}`,
    `Pick the project from this list by what the work is about. Always call the tool: if no project fits well, use the closest one, preferring the first listed.`,
    list,
  ].join("\n");
}

function errorResult(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

type EventThread = PluginThreadEventPayloads["thread.created"]["thread"];

function threadTitle(thread: EventThread): string {
  const title = (thread.title ?? thread.titleFallback ?? "").trim();
  return title === "" ? PLACEHOLDER_TITLE : oneLine(title, 120);
}

export function registerAutoTrack(
  bb: BbPluginApi,
  store: TasksApiStore,
  autoTrackEnabled: () => boolean,
  eagerDelayMs: number = EAGER_DELAY_MS,
): void {
  const tasks = registerHandlers(bb, store);
  const delegation = delegationHandlers(bb, store);

  async function createProvisionalTask(
    thread: EventThread,
    fresh: EventThread,
  ): Promise<void> {
    if (!autoTrackEnabled()) return;
    if (thread.parentThreadId !== null || thread.sourceThreadId !== null) return;
    if (thread.originKind !== null || thread.originPluginId !== null) return;
    if (thread.visibility !== "visible" || thread.deletedAt !== null) return;
    if (isRecentlyUntracked(thread.id)) return;
    if (store.tasks.listTasksByThreadId(thread.id).length > 0) return;
    if (store.tasks.listProjectsByThreadId(thread.id).length > 0) return;
    const project = candidateProjects(store, thread.projectId)[0];
    if (!project) return;
    const title = threadTitle(fresh);
    const created = await tasks.createTask(
      tasksRpcContract.createTask.input.parse({ projectId: project.id, title }),
    );
    if (!created.ok) return;
    await delegation.taskThreadsAttach(
      delegationRpcContract.taskThreadsAttach.input.parse({
        taskId: created.task.id,
        threadId: thread.id,
      }),
    );
    setProvisional(thread.id, {
      taskId: created.task.id,
      title,
      offered: false,
    });
  }

  async function syncProvisionalTitle(thread: EventThread): Promise<void> {
    const entry = getProvisional(thread.id);
    if (!entry) return;
    const next = threadTitle(thread);
    if (next === entry.title || next === PLACEHOLDER_TITLE) return;
    const task = store.tasks.getTask(entry.taskId);
    if (!task || task.title !== entry.title) return;
    const updated = await tasks.updateTask(
      tasksRpcContract.updateTask.input.parse({
        taskId: task.id,
        title: next,
        authorName: "Tomato",
      }),
    );
    if (updated.ok) entry.title = next;
  }

  function guarded(work: () => Promise<void>): void {
    work().catch((error: unknown) => {
      bb.log.warn(
        `auto-track failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  bb.events.on("thread.created", ({ thread }) => {
    setTimeout(
      () =>
        guarded(async () => {
          const fresh = await bb.sdk.threads.get({ threadId: thread.id });
          await createProvisionalTask(thread, fresh);
        }),
      eagerDelayMs,
    );
  });
  bb.events.on("thread.active", ({ thread }) => {
    guarded(() => syncProvisionalTitle(thread));
  });
  bb.events.on("thread.idle", ({ thread }) => {
    guarded(() => syncProvisionalTitle(thread));
  });

  bb.agents.registerTool({
    name: TRACK_THREAD_TOOL,
    description:
      "Create a Tomato task for the work in this thread and attach the thread to it.",
    presentation: {
      label: { pending: "Creating task", completed: "Created task" },
    },
    parameters: z
      .object({
        project: z
          .string()
          .describe(
            "Tomato project prefix such as ABC, from the listed projects",
          ),
        title: z
          .string()
          .max(TITLE_MAX_CHARS)
          .describe("Concise task title, 2-5 words"),
      })
      .strict(),
    async execute({ project: address, title }, ctx) {
      const existing = store.tasks.listTasksByThreadId(ctx.threadId)[0];
      const provisional = getProvisional(ctx.threadId);
      const refining = existing !== undefined && provisional?.taskId === existing.id;
      if (existing && !refining) {
        return `This thread is already tracked as ${existing.key}.`;
      }
      const prefix = address.trim().toUpperCase();
      const project = store.tasks
        .listProjects()
        .find(
          (entry) => entry.prefix === prefix || entry.id === address.trim(),
        );
      if (!project) {
        return errorResult(
          `project not found: ${address}; pass one of the listed project prefixes`,
        );
      }
      const trimmed = title.trim().replace(/\.$/, "");
      if (!trimmed) return errorResult("title must not be blank");
      if (trimmed.split(/\s+/).length > TITLE_MAX_WORDS) {
        return errorResult(
          `title is too long; use 2-5 words, for example "Fix empty space"`,
        );
      }
      if (existing && refining) {
        let current = existing;
        if (existing.projectId !== project.id) {
          const moved = await tasks.moveTaskToProject(
            tasksRpcContract.moveTaskToProject.input.parse({
              taskId: existing.id,
              projectId: project.id,
              authorName: "Tomato",
            }),
          );
          if (!moved.ok) return errorResult(moved.error.message);
          current = moved.task;
        }
        const renamed = await tasks.updateTask(
          tasksRpcContract.updateTask.input.parse({
            taskId: current.id,
            title: trimmed,
            authorName: "Tomato",
          }),
        );
        if (!renamed.ok) return errorResult(renamed.error.message);
        clearProvisional(ctx.threadId);
        return `Tracked this thread as ${renamed.task.key} "${renamed.task.title}" in ${project.prefix}.`;
      }
      const created = await tasks.createTask(
        tasksRpcContract.createTask.input.parse({
          projectId: project.id,
          title: trimmed,
        }),
      );
      if (!created.ok) return errorResult(created.error.message);
      await delegation.taskThreadsAttach(
        delegationRpcContract.taskThreadsAttach.input.parse({
          taskId: created.task.id,
          threadId: ctx.threadId,
        }),
      );
      return `Tracked this thread as ${created.task.key} "${created.task.title}" in ${project.prefix}.`;
    },
  });
}
