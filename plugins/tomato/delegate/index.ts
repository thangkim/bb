import type { BbPluginApi, PluginRpcHandlers } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type {
  Attachment,
  Comment,
  Preset,
  Project,
  Task,
  TasksStore,
  TaskThreadLiveStatus,
} from "../db";
import {
  publishCommentsChanged,
  publishProjectsChanged,
  publishTasksChanged,
  type TasksApiStore,
} from "../api";
import {
  presetPermissionModeSchema,
  presetReasoningLevelSchema,
  presetServiceTierSchema,
} from "../shared/contract";
import { displayName } from "../shared/display-name";
import { errorMessage } from "../shared/errors";
import { truncateToWidth } from "../shared/text-measure";
import { delegationRpcContract } from "./contract";
import {
  attachSplitThread,
  composeClaimsFor,
  MANUAL_PRESET_NAME,
  publishThreadsChanged,
  registerComposeAttach,
} from "./compose";

export { publishThreadsChanged };

const MAX_DELEGATED_THREAD_TITLE_WIDTH = 120;
const SYSTEM_AUTHOR_NAME = "Tomato";

const presetExecutionSchema = z
  .object({
    providerId: z.string().trim().min(1),
    model: z.string().trim().min(1),
    reasoningLevel: presetReasoningLevelSchema,
    serviceTier: presetServiceTierSchema.nullable(),
    permissionMode: presetPermissionModeSchema,
  })
  .strict();

type DelegationErrorCode = "project_not_linked" | "spawn_target_invalid";

class DelegationError extends Error {
  constructor(
    readonly code: DelegationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DelegationError";
  }
}

interface ProjectSeedPromptInput {
  project: Project;
  projectTasks: readonly Task[];
  attachments: readonly Pick<Attachment, "id" | "fileName">[];
  presetInstructions: string;
  extraInstructions?: string;
}

interface SeedPromptInput {
  task: Task;
  project: Project;
  projectTasks: readonly Task[];
  attachments: readonly Pick<Attachment, "id" | "fileName">[];
  recentComments: readonly Comment[];
  presetInstructions: string;
  extraInstructions?: string;
}

function markdownSection(title: string, body: string): string {
  return `## ${title}\n\n${body}`;
}

function formatProjectTasks(tasks: readonly Task[]): string {
  if (tasks.length === 0) return "None.";
  return tasks
    .map(
      (task) =>
        `- [${task.status === "done" ? "x" : " "}] ${task.key} · ${task.title}`,
    )
    .join("\n");
}

function formatAttachments(
  attachments: readonly Pick<Attachment, "id" | "fileName">[],
): string {
  if (attachments.length === 0) return "None.";
  return attachments
    .map(
      (attachment) =>
        `- ${attachment.fileName} · ${attachment.id}\n` +
        `  Fetch with: bb tomato attachment get ${attachment.id} --out <path>`,
    )
    .join("\n");
}

function formatComments(comments: readonly Comment[]): string {
  if (comments.length === 0) return "None.";
  return comments
    .map(
      (comment) =>
        `### ${comment.authorName} · ${comment.kind} · ${comment.createdAt}\n\n${comment.body}`,
    )
    .join("\n\n");
}

export function buildSeedPrompt(input: SeedPromptInput): string {
  const sections = [
    `# ${input.task.key} · ${input.task.title}`,
    markdownSection(
      "Description",
      input.task.description.trim() || "No description provided.",
    ),
    markdownSection(
      "Project context",
      [
        `- Name: ${input.project.name}`,
        `- Status: ${displayName(input.project.status)}`,
        `- Linked bb project: ${input.project.linkedBbProjectId ?? "Not linked"}`,
        ...(input.project.description.trim()
          ? ["", input.project.description.trim()]
          : []),
      ].join("\n"),
    ),
    markdownSection(
      "Other tasks in this project",
      formatProjectTasks(input.projectTasks),
    ),
    markdownSection("Attachments", formatAttachments(input.attachments)),
    markdownSection("Recent comments", formatComments(input.recentComments)),
    markdownSection(
      "Report-back contract",
      `You are working on task ${input.task.key}. Use the bb tomato CLI: comment substantive updates (bb tomato comment ${input.task.key} --body ...), attach result artifacts, mark the task done when the work is complete (bb tomato update ${input.task.key} --status done) or explain blockage in a comment. Your thread is already attached to the task.`,
    ),
  ];

  appendInstructions(
    sections,
    input.presetInstructions,
    input.extraInstructions,
  );

  return `${sections.join("\n\n")}\n`;
}

function appendInstructions(
  sections: string[],
  presetInstructions: string,
  extraInstructions: string | undefined,
): void {
  if (presetInstructions.trim()) {
    sections.push(
      markdownSection("Preset instructions", presetInstructions.trim()),
    );
  }
  if (extraInstructions?.trim()) {
    sections.push(
      markdownSection("Additional instructions", extraInstructions.trim()),
    );
  }
}

export function buildProjectSeedPrompt(input: ProjectSeedPromptInput): string {
  const { project } = input;
  const sections = [
    `# ${project.prefix} · ${project.name}`,
    markdownSection(
      "Description",
      project.description.trim() || "No description provided.",
    ),
    markdownSection(
      "Project details",
      [
        `- Status: ${displayName(project.status)}`,
        `- Priority: ${displayName(project.priority)}`,
        `- Due: ${project.dueDate ?? "None"}`,
        `- Linked bb project: ${project.linkedBbProjectId ?? "Not linked"}`,
      ].join("\n"),
    ),
    markdownSection(
      "Tasks in this project",
      formatProjectTasks(input.projectTasks),
    ),
    markdownSection("Attachments", formatAttachments(input.attachments)),
    markdownSection(
      "Report-back contract",
      `You are working on project ${project.prefix} as a whole, not on one task. Use the bb tomato CLI: add tasks for new work (bb tomato create --project ${project.prefix} --title ...), comment substantive updates on the task they concern (bb tomato comment <key> --body ...), and mark tasks done when their work is complete (bb tomato update <key> --status done). Your thread is already attached to the project.`,
    ),
  ];
  appendInstructions(
    sections,
    input.presetInstructions,
    input.extraInstructions,
  );
  return `${sections.join("\n\n")}\n`;
}

function projectThreadTitle(project: Project): string {
  return truncateToWidth(
    `${project.prefix} · ${project.name}`,
    MAX_DELEGATED_THREAD_TITLE_WIDTH,
  );
}

function delegatedThreadTitle(task: Task): string {
  return truncateToWidth(
    `${task.key} · ${task.title}`,
    MAX_DELEGATED_THREAD_TITLE_WIDTH,
  );
}

function requireTask(store: TasksStore, taskId: string): Task {
  const task = store.getTask(taskId);
  if (!task) throw new Error(`Task not found: ${taskId}`);
  return task;
}

function requireProject(store: TasksStore, projectId: string): Project {
  const project = store.getProject(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  return project;
}

function requirePreset(store: TasksStore, presetId: string): Preset {
  const preset = store.getPreset(presetId);
  if (!preset) throw new Error(`Preset not found: ${presetId}`);
  return preset;
}

function requireLinkedBbProject(project: Project): string {
  if (project.linkedBbProjectId) return project.linkedBbProjectId;
  throw new DelegationError(
    "project_not_linked",
    `Project "${project.name}" is not linked to a bb project`,
  );
}

function collectAttachments(
  store: TasksStore,
  taskId: string,
  comments: readonly Comment[],
): Attachment[] {
  const attachments = new Map<string, Attachment>();
  for (const attachment of store.listAttachmentsForTask(taskId)) {
    attachments.set(attachment.id, attachment);
  }
  for (const comment of comments) {
    for (const attachment of store.listAttachmentsForComment(comment.id)) {
      attachments.set(attachment.id, attachment);
    }
  }
  return [...attachments.values()];
}

type SpawnEnvironment = Parameters<
  BbPluginApi["sdk"]["threads"]["spawn"]
>[0]["environment"];

async function presetSpawnEnvironment(
  bb: BbPluginApi,
  preset: Preset,
): Promise<SpawnEnvironment> {
  if (preset.environmentKind === "project-default") {
    return { type: "project-default" };
  }

  const hostId =
    preset.machineId ?? (await bb.sdk.system.config()).primaryHostId;
  if (hostId === null) {
    throw new DelegationError(
      "spawn_target_invalid",
      "Could not create a worktree because BB has no default machine",
    );
  }
  return {
    type: "host",
    hostId,
    workspace: {
      type: "managed-worktree",
      baseBranch:
        preset.baseBranch === null
          ? { kind: "default" }
          : { kind: "named", name: preset.baseBranch },
    },
  };
}

async function spawnPresetThread(
  bb: BbPluginApi,
  preset: Preset,
  input: { projectId: string; title: string; prompt: string },
): Promise<{ id: string }> {
  const execution = presetExecutionSchema.parse({
    providerId: preset.providerId,
    model: preset.modelId,
    reasoningLevel: preset.reasoningLevel,
    serviceTier: preset.serviceTier,
    permissionMode: preset.permissionMode,
  });
  const environment = await presetSpawnEnvironment(bb, preset);
  return bb.sdk.threads
    .spawn({
      projectId: input.projectId,
      environment,
      providerId: execution.providerId,
      model: execution.model,
      reasoningLevel: execution.reasoningLevel,
      ...(execution.serviceTier === null
        ? {}
        : { serviceTier: execution.serviceTier }),
      permissionMode: execution.permissionMode,
      title: input.title,
      prompt: input.prompt,
    })
    .catch((error: unknown) => mapSpawnTargetError(error, preset));
}

function isBbHttpError(
  error: unknown,
): error is Error & { code: string | null; status: number } {
  return (
    error instanceof Error &&
    "code" in error &&
    (typeof error.code === "string" || error.code === null) &&
    "status" in error &&
    typeof error.status === "number"
  );
}

const SPAWN_TARGET_ERROR_CODES = new Set([
  "host_not_found",
  "host_unavailable",
  "invalid_request",
  "project_unavailable",
  "unsupported_host",
  "workspace_unavailable",
]);

function mapSpawnTargetError(error: unknown, preset: Preset): never {
  if (
    preset.environmentKind === "new-worktree" &&
    isBbHttpError(error) &&
    error.code !== null &&
    SPAWN_TARGET_ERROR_CODES.has(error.code)
  ) {
    const machine = preset.machineId ?? "the default machine";
    const branch = preset.baseBranch ?? "the default branch";
    const detail = error.message.replace(/^HTTP \d+:\s*/u, "");
    throw new DelegationError(
      "spawn_target_invalid",
      `Could not create a worktree on ${machine} from ${branch}: ${detail}`,
    );
  }
  throw error;
}

export function createSystemComment(
  store: TasksStore,
  input: {
    taskId: string;
    presetName: string;
    threadId: string;
    body: string;
  },
): void {
  store.createComment({
    taskId: input.taskId,
    kind: "system",
    authorName: SYSTEM_AUTHOR_NAME,
    presetName: input.presetName,
    threadId: input.threadId,
    body: input.body,
    notifiedCount: 0,
  });
}

type SdkThread = Awaited<ReturnType<BbPluginApi["sdk"]["threads"]["get"]>>;

function taskThreadLiveStatus(thread: SdkThread): TaskThreadLiveStatus {
  if (thread.deletedAt != null) return "completed";
  switch (thread.status) {
    case "pending":
    case "starting":
      return "starting";
    case "active":
    case "stopping":
      return "working";
    case "idle":
      return "idle";
    case "error":
      return "failed";
  }
}

export function handlers(
  bb: BbPluginApi,
  store: TasksApiStore,
): PluginRpcHandlers<typeof delegationRpcContract> {
  return {
    async delegate(input) {
      const task = requireTask(store.tasks, input.taskId);
      const project = requireProject(store.tasks, task.projectId);
      const linkedBbProjectId = requireLinkedBbProject(project);
      const preset = requirePreset(store.tasks, input.presetId);
      const comments = store.tasks.listComments(task.id);
      const recentComments = comments.slice(-5);
      const title = delegatedThreadTitle(task);
      const prompt = buildSeedPrompt({
        task,
        project,
        projectTasks: store.tasks
          .listTasks({ projectId: project.id })
          .filter((candidate) => candidate.id !== task.id),
        attachments: collectAttachments(store.tasks, task.id, comments),
        recentComments,
        presetInstructions: preset.instructions,
        extraInstructions: input.extraInstructions,
      });

      const thread = await spawnPresetThread(bb, preset, {
        projectId: linkedBbProjectId,
        title,
        prompt,
      });

      const taskThread = store.transaction(() => {
        const attached = store.tasks.upsertTaskThread({
          taskId: task.id,
          threadId: thread.id,
          presetName: preset.name,
          title,
          liveStatus: "starting",
        });

        if (project.status === "backlog" || project.status === "todo") {
          store.tasks.updateProject(project.id, { status: "in_progress" });
        }

        createSystemComment(store.tasks, {
          taskId: task.id,
          presetName: preset.name,
          threadId: thread.id,
          body: `Dispatched to ${preset.name}`,
        });
        return attached;
      });

      try {
        const currentThread = await bb.sdk.threads.get({ threadId: thread.id });
        const currentLiveStatus = taskThreadLiveStatus(currentThread);
        if (currentLiveStatus !== taskThread.liveStatus) {
          store.tasks.updateTaskThreadStatus(taskThread.id, currentLiveStatus);
        }
      } catch (error) {
        bb.log.warn(
          `Could not read delegated thread ${thread.id} after attach: ${errorMessage(
            error,
          )}`,
        );
      }

      publishThreadsChanged(bb, task.id);
      publishTasksChanged(bb, task.id, task.projectId);
      publishProjectsChanged(bb, project.id);
      publishCommentsChanged(bb, task.id);
      return { threadId: thread.id };
    },

    async delegateProject(input) {
      const project = requireProject(store.tasks, input.projectId);
      const linkedBbProjectId = requireLinkedBbProject(project);
      const preset = requirePreset(store.tasks, input.presetId);
      const title = projectThreadTitle(project);
      const prompt = buildProjectSeedPrompt({
        project,
        projectTasks: store.tasks.listTasks({ projectId: project.id }),
        attachments: store.tasks.listAttachmentsForProject(project.id),
        presetInstructions: preset.instructions,
        extraInstructions: input.extraInstructions,
      });

      const thread = await spawnPresetThread(bb, preset, {
        projectId: linkedBbProjectId,
        title,
        prompt,
      });

      store.transaction(() => {
        store.tasks.upsertProjectThread({
          projectId: project.id,
          threadId: thread.id,
          title,
        });
        if (project.status === "backlog" || project.status === "todo") {
          store.tasks.updateProject(project.id, { status: "in_progress" });
        }
      });

      publishProjectsChanged(bb, project.id);
      return { threadId: thread.id };
    },

    async taskThreadsAttach(input) {
      const task = requireTask(store.tasks, input.taskId);
      const thread = await bb.sdk.threads.get({ threadId: input.threadId });
      const title = truncateToWidth(
        thread.title ?? thread.titleFallback ?? delegatedThreadTitle(task),
        MAX_DELEGATED_THREAD_TITLE_WIDTH,
      );

      store.tasks.upsertTaskThread({
        taskId: task.id,
        threadId: thread.id,
        presetName: MANUAL_PRESET_NAME,
        title,
        liveStatus: taskThreadLiveStatus(thread),
      });

      publishThreadsChanged(bb, task.id);
      publishTasksChanged(bb, task.id, task.projectId);
      return { threadId: thread.id };
    },

    async taskThreadsDetach(input) {
      const task = requireTask(store.tasks, input.taskId);
      const taskThread = store.tasks.getTaskThreadByThreadId(
        task.id,
        input.threadId,
      );
      if (!taskThread) {
        throw new Error(
          `Thread ${input.threadId} is not attached to ${task.key}`,
        );
      }
      store.tasks.deleteTaskThread(taskThread.id);

      publishThreadsChanged(bb, task.id);
      publishTasksChanged(bb, task.id, task.projectId);
      return { threadId: taskThread.threadId };
    },

    async projectThreadsAttach(input) {
      const project = requireProject(store.tasks, input.projectId);
      const thread = await bb.sdk.threads.get({ threadId: input.threadId });
      const title = truncateToWidth(
        thread.title ?? thread.titleFallback ?? project.name,
        MAX_DELEGATED_THREAD_TITLE_WIDTH,
      );

      store.tasks.upsertProjectThread({
        projectId: project.id,
        threadId: thread.id,
        title,
      });

      publishProjectsChanged(bb, project.id);
      return { threadId: thread.id };
    },

    projectThreadsCompose(input) {
      const project = requireProject(store.tasks, input.projectId);
      const bbProjectId = requireLinkedBbProject(project);
      composeClaimsFor(bb).claim(bbProjectId, {
        kind: "project",
        projectId: project.id,
      });
      return { bbProjectId };
    },

    taskThreadsCompose(input) {
      const task = requireTask(store.tasks, input.taskId);
      const project = requireProject(store.tasks, task.projectId);
      const bbProjectId = requireLinkedBbProject(project);
      composeClaimsFor(bb).claim(bbProjectId, { kind: "task", taskId: task.id });
      return { bbProjectId };
    },

    threadsComposeUntracked(input) {
      composeClaimsFor(bb).claim(input.bbProjectId, { kind: "untracked" });
      return { bbProjectId: input.bbProjectId };
    },

    async threadSplitAttach(input) {
      const [source, thread] = await Promise.all([
        bb.sdk.threads.get({ threadId: input.sourceThreadId }),
        bb.sdk.threads.get({ threadId: input.threadId }),
      ]);
      return attachSplitThread(bb, store, composeClaimsFor(bb), {
        source,
        thread,
        paneAgeMs: input.paneAgeMs,
        liveStatus: taskThreadLiveStatus(thread),
        now: Date.now(),
      });
    },

    async projectThreadsDetach(input) {
      const project = requireProject(store.tasks, input.projectId);
      const projectThread = store.tasks.getProjectThreadByThreadId(
        project.id,
        input.threadId,
      );
      if (!projectThread) {
        throw new Error(
          `Thread ${input.threadId} is not attached to ${project.name}`,
        );
      }
      store.tasks.deleteProjectThread(projectThread.id);

      publishProjectsChanged(bb, project.id);
      return { threadId: projectThread.threadId };
    },
  };
}

export function registerDelegation(
  bb: BbPluginApi,
  store: TasksApiStore,
): void {
  bb.rpc.register(delegationRpcContract, handlers(bb, store));
  registerComposeAttach(bb, store);
}
