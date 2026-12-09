import type { BbPluginApi, PluginRpcHandlers } from "@get-bb/plugin-sdk";
import type { TasksApiStore } from "../api";
import { candidateProjects, titleExamples } from "../auto-track";
import type { Project } from "../shared/contract";
import { proposeRpcContract } from "./contract";

export function proposeTaskPrompt(
  attached: Project | null,
  projects: readonly Project[],
  examples: readonly string[],
): string {
  const style =
    examples.length > 0
      ? ` Match the user's own titles: ${examples.map((title) => JSON.stringify(title)).join(", ")}.`
      : "";
  const title = `The title names the work in 2-5 words (40 characters at most): sentence case, no trailing period.${style}`;
  if (attached) {
    return [
      `Tomato request: this thread is attached to project ${attached.prefix} ${JSON.stringify(attached.name)} but has no task yet.`,
      `Read this thread and propose a task title. ${title}`,
      `Do not create anything yet. Reply with the proposed title and ask me to confirm or give a different title.`,
      `After I confirm, run: bb tomato create --project ${attached.prefix} --title "<title>", then bb tomato attach <new task key>.`,
    ].join("\n");
  }
  const list = projects
    .map((project) => `- ${project.prefix} ${JSON.stringify(project.name)}`)
    .join("\n");
  return [
    `Tomato request: this thread has no Tomato project or task.`,
    `Read this thread. Propose the best-fitting project from this list and a task title. ${title}`,
    list,
    `Do not create anything yet. Reply with the proposed project and title, and ask me to confirm or change either one.`,
    `After I confirm, run: bb tomato create --project <prefix> --title "<title>", then bb tomato attach <new task key>, then bb tomato project attach <prefix>.`,
  ].join("\n");
}

export function proposeHandlers(
  bb: BbPluginApi,
  store: TasksApiStore,
): PluginRpcHandlers<typeof proposeRpcContract> {
  return {
    async proposeThreadTask({ threadId }) {
      if (store.tasks.listTasksByThreadId(threadId).length > 0) {
        return { status: "tracked" };
      }
      const thread = await bb.sdk.threads.get({ threadId });
      const attached = store.tasks.listProjectsByThreadId(threadId)[0] ?? null;
      const projects = candidateProjects(store, thread.projectId);
      if (!attached && projects.length === 0) return { status: "no-projects" };
      await bb.sdk.threads.send({
        threadId,
        input: [
          {
            type: "text",
            text: proposeTaskPrompt(attached, projects, titleExamples(store)),
            mentions: [],
          },
        ],
        mode: "steer-if-active",
      });
      return { status: "asked" };
    },
  };
}

export function registerPropose(bb: BbPluginApi, store: TasksApiStore): void {
  bb.rpc.register(proposeRpcContract, proposeHandlers(bb, store));
}
