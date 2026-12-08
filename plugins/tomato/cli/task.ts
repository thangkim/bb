import { resolve } from "node:path";
import { cliCommand } from "@get-bb/plugin-sdk";
import {
  publishAttachmentChanged,
  saveAttachmentFromBytes,
} from "../attachments";
import {
  tasksRpcContract,
  PRIORITIES,
  TASK_STATUSES,
  type Attachment,
  type Project,
  type Task,
} from "../shared/contract";
import { errorMessage } from "../shared/errors";
import {
  TASK_SORTS,
  TASKS_PAGE_DEFAULT_LIMIT,
  TASKS_PAGE_MAX_LIMIT,
} from "../shared/pagination";
import { bytes, detail, table } from "./format";
import {
  JSON_OPTION,
  MACHINE_OPTION,
  PROJECT_OPTION,
  KEY_POSITIONAL,
  CliError,
  guard,
  unwrapTask,
  type CliEnv,
} from "./common";
import {
  resolveClientHostId,
  readAttachmentSource,
  attachmentFileName,
  readTextOption,
} from "./client-files";
import {
  listProjects,
  resolveProject,
  selectedProject,
  resolveTask,
  projectLabels,
  resolveLabel,
  labelsForTaskList,
} from "./resolve";
import { listTaskAttachments } from "./attachment-helpers";

const ACTIVE_THREAD_STATUSES = new Set(["starting", "working"]);

export function taskCommands({ bb, store, domain }: CliEnv) {
  return {
    create: cliCommand({
      summary: "Create a task",
      unexpectedPositionalHint: "the task title belongs in --title <title>.",
      options: {
        project: PROJECT_OPTION,
        title: {
          type: "string",
          required: true,
          aliases: ["name", "subject"],
          description: "Task title",
        },
        description: {
          type: "string",
          placeholder: "markdown",
          aliases: ["body", "details", "text", "content"],
          description:
            "Markdown description; use --description-file for long text",
        },
        "description-file": {
          type: "string",
          placeholder: "path",
          description:
            "Read the description from this UTF-8 file on the invoking machine",
        },
        priority: {
          type: "enum",
          values: PRIORITIES,
          default: "none",
          description: "Task priority",
        },
        label: {
          type: "string",
          repeatable: true,
          split: ",",
          placeholder: "name",
          aliases: ["labels"],
          description:
            "Existing label name; repeat the flag or pass a comma-separated list",
        },
        due: {
          type: "string",
          placeholder: "YYYY-MM-DD",
          aliases: ["due-date"],
          description: "Due date as a calendar date, YYYY-MM-DD",
        },
        attach: {
          type: "string",
          repeatable: true,
          placeholder: "path",
          aliases: ["file", "attachment"],
          description:
            "File to attach, repeatable; read from the invoking machine, at most 25 MB each",
        },
        machine: MACHINE_OPTION,
        json: JSON_OPTION,
      },
      constraints: [
        {
          kind: "at-most-one",
          options: ["description", "description-file"],
        },
      ],
      run(input, ctx) {
        return guard(async () => {
          const attachPaths = input.options.attach.map((path) =>
            resolve(ctx.cwd ?? process.cwd(), path),
          );
          const descriptionFile = input.options["description-file"];
          const usesClientFiles =
            attachPaths.length > 0 || descriptionFile !== undefined;
          if (input.options.machine !== undefined && !usesClientFiles) {
            throw new CliError(
              "--machine requires --attach or --description-file",
            );
          }
          const clientHostId = usesClientFiles
            ? await resolveClientHostId(bb, domain, input.options.machine, ctx)
            : undefined;
          const attachSources: Array<{ path: string; bytes: Buffer }> = [];
          for (const path of attachPaths) {
            attachSources.push({
              path,
              bytes: await readAttachmentSource(bb, clientHostId, path),
            });
          }
          const project = await selectedProject(
            domain,
            ctx,
            input.options.project,
            true,
          );
          if (!project) throw new CliError("project is required");
          const labels = await projectLabels(domain, project.id);
          const labelIds = input.options.label.map(
            (name) => resolveLabel(labels, name).id,
          );
          const created = tasksRpcContract.createTask.input.parse({
            projectId: project.id,
            title: input.options.title,
            description:
              (await readTextOption(
                bb,
                ctx,
                clientHostId,
                input.options.description,
                descriptionFile,
              )) ?? "",
            priority: input.options.priority,
            dueDate: input.options.due ?? null,
            labelIds,
          });
          const task = unwrapTask(
            tasksRpcContract.createTask.output.parse(
              await domain.createTask(created),
            ),
          );
          const attachments: Attachment[] = [];
          const failedAttachments: Array<{ path: string; error: string }> = [];
          for (const source of attachSources) {
            try {
              const attachment = await saveAttachmentFromBytes(
                store.tasks,
                source.bytes,
                {
                  taskId: task.id,
                  fileName: attachmentFileName(source.path),
                },
              );
              publishAttachmentChanged(bb, store.tasks, attachment);
              attachments.push(attachment);
            } catch (error) {
              failedAttachments.push({
                path: source.path,
                error: errorMessage(error),
              });
            }
          }
          const stdout = input.options.json
            ? JSON.stringify({ task, attachments, failedAttachments })
            : [
                `Created ${task.key}  ${task.title}`,
                ...attachments.map(
                  (attachment) =>
                    `Attached ${attachment.fileName}  ${attachment.id}`,
                ),
                ...failedAttachments.map(
                  (entry) => `Failed to attach ${entry.path}: ${entry.error}`,
                ),
                ...failedAttachments.map(
                  (entry) =>
                    `Retry with: bb tomato attachment add ${task.key} --file ${entry.path}`,
                ),
              ].join("\n");
          if (failedAttachments.length === 0) return stdout;
          return {
            exitCode: 1,
            stdout,
            stderr: `created ${task.key}, but ${failedAttachments.length} of ${attachPaths.length} attachments failed; see stdout for per-file recovery commands`,
          };
        });
      },
    }),

    list: cliCommand({
      summary: "List and filter tasks",
      options: {
        project: PROJECT_OPTION,
        status: {
          type: "enum",
          values: TASK_STATUSES,
          repeatable: true,
          split: ",",
          aliases: ["statuses", "state"],
          description:
            "Keep only todo (not done) or done tasks; repeat the flag or pass a comma-separated list",
        },
        priority: {
          type: "enum",
          values: PRIORITIES,
          repeatable: true,
          split: ",",
          aliases: ["priorities"],
          description:
            "Keep only these priorities; repeat the flag or pass a comma-separated list",
        },
        label: {
          type: "string",
          repeatable: true,
          split: ",",
          placeholder: "name",
          aliases: ["labels"],
          description:
            "Keep only tasks carrying these label names; repeat or comma-separate",
        },
        active: {
          type: "boolean",
          description: "Keep only tasks with a live agent thread",
        },
        search: {
          type: "string",
          placeholder: "query",
          aliases: ["query", "q"],
          description: "Match title and description text",
        },
        sort: {
          type: "enum",
          values: TASK_SORTS,
          default: "manual",
          description: "Row order",
        },
        limit: {
          type: "integer",
          min: 1,
          max: TASKS_PAGE_MAX_LIMIT,
          default: TASKS_PAGE_DEFAULT_LIMIT,
          description: "Rows per page",
        },
        cursor: {
          type: "string",
          placeholder: "opaque",
          description:
            "Continue from a previous page's nextCursor with identical filters",
        },
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const project = await selectedProject(
            domain,
            ctx,
            input.options.project,
            false,
          );
          const projects = project ? [project] : await listProjects(domain);
          const labelById = await labelsForTaskList(domain, projects);
          const labelIds = input.options.label.map((name) => {
            const matches = [...labelById.values()].filter(
              (label) => label.name.toLowerCase() === name.trim().toLowerCase(),
            );
            if (matches.length === 0) {
              throw new CliError(`label not found: ${name}`, {
                code: "label_not_found",
              });
            }
            if (matches.length > 1 && !project) {
              throw new CliError(
                `label name exists in multiple projects; pass --project: ${name}`,
                { code: "label_ambiguous" },
              );
            }
            return matches[0]!.id;
          });
          const limit = input.options.limit;
          const result = tasksRpcContract.listTasks.output.parse(
            await domain.listTasks(
              tasksRpcContract.listTasks.input.parse({
                projectId: project?.id,
                statuses:
                  input.options.status.length > 0
                    ? input.options.status
                    : undefined,
                priorities:
                  input.options.priority.length > 0
                    ? input.options.priority
                    : undefined,
                labelIds: labelIds.length > 0 ? labelIds : undefined,
                activeOnly: input.options.active,
                search: input.options.search,
                sort: input.options.sort,
                limit,
                cursor: input.options.cursor,
              }),
            ),
          );
          const tasks = [];
          for (const task of result.tasks) {
            const threadResult = tasksRpcContract.listTaskThreads.output.parse(
              await domain.listTaskThreads(
                tasksRpcContract.listTaskThreads.input.parse({
                  taskId: task.id,
                }),
              ),
            );
            tasks.push({
              ...task,
              labels: task.labelIds.map((id) => labelById.get(id)?.name ?? id),
              agentsWorking: threadResult.taskThreads.filter((thread) =>
                ACTIVE_THREAD_STATUSES.has(thread.liveStatus),
              ).length,
            });
          }
          if (input.options.json) {
            return JSON.stringify({
              tasks,
              nextCursor: result.nextCursor,
              limit,
            });
          }
          const output = table(
            ["KEY", "STATUS", "PRIORITY", "DUE", "TITLE", "LABELS", "AGENTS"],
            tasks.map((task) => [
              task.key,
              task.status,
              task.priority,
              task.dueDate ?? "-",
              task.title,
              task.labels.join(", ") || "-",
              task.agentsWorking,
            ]),
            "No tasks.",
          );
          return result.nextCursor === null
            ? output
            : `${output}\n\nMore results are available. Re-run with the same filters and add: --limit ${limit} --cursor ${result.nextCursor}`;
        });
      },
    }),

    show: cliCommand({
      summary: "Show full task details",
      aliases: ["get"],
      suggestFor: ["view", "read", "info", "detail", "details", "describe"],
      positionals: [KEY_POSITIONAL],
      options: { json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const project = await resolveProject(domain, task.projectId);
          const allLabels = await projectLabels(domain, project.id);
          const labelById = new Map(
            allLabels.map((label) => [label.id, label]),
          );
          const labels = task.labelIds
            .map((id) => labelById.get(id)!)
            .filter(Boolean);
          const comments = tasksRpcContract.listComments.output.parse(
            await domain.listComments(
              tasksRpcContract.listComments.input.parse({
                taskId: task.id,
              }),
            ),
          ).comments;
          const attachments = await listTaskAttachments(
            domain,
            task.id,
            comments,
          );
          const taskThreads = tasksRpcContract.listTaskThreads.output.parse(
            await domain.listTaskThreads(
              tasksRpcContract.listTaskThreads.input.parse({
                taskId: task.id,
              }),
            ),
          ).taskThreads;
          const { pullRequests, unavailableThreadIds } =
            tasksRpcContract.listTaskPullRequests.output.parse(
              await domain.listTaskPullRequests(
                tasksRpcContract.listTaskPullRequests.input.parse({
                  taskId: task.id,
                }),
              ),
            );
          if (input.options.json) {
            return JSON.stringify({
              task,
              project,
              labels,
              attachments,
              taskThreads,
              pullRequests,
              pullRequestUnavailableThreadIds: unavailableThreadIds,
              comments,
            });
          }
          return [
            detail([
              ["Task", `${task.key} — ${task.title}`],
              ["ID", task.id],
              ["Project", `${project.prefix} — ${project.name}`],
              ["Status", task.status],
              ["Priority", task.priority],
              ["Due", task.dueDate ?? "-"],
              ["Labels", labels.map((label) => label.name).join(", ") || "-"],
              ["Created", task.createdAt],
              ["Updated", task.updatedAt],
            ]),
            `Description\n${task.description || "(none)"}`,
            `Attachments\n${table(
              ["ID", "NAME", "SIZE"],
              attachments.map((attachment) => [
                attachment.id,
                attachment.fileName,
                bytes(attachment.sizeBytes),
              ]),
              "(none)",
            )}`,
            `Attached threads\n${table(
              ["THREAD", "STATUS", "PRESET", "TITLE"],
              taskThreads.map((thread) => [
                thread.threadId,
                thread.liveStatus,
                thread.presetName,
                thread.title,
              ]),
              "(none)",
            )}`,
            `Pull requests\n${table(
              ["PR", "STATE", "TITLE", "URL"],
              pullRequests.map((pullRequest) => [
                `#${pullRequest.number}`,
                pullRequest.state,
                pullRequest.title,
                pullRequest.url,
              ]),
              "(none)",
            )}${
              unavailableThreadIds.length > 0
                ? `\nPR lookup unavailable for: ${unavailableThreadIds.join(", ")}`
                : ""
            }`,
            `Comments\n${table(
              ["TIME", "KIND", "AUTHOR", "PROVIDER", "BODY"],
              comments.map((comment) => [
                comment.createdAt,
                comment.kind,
                comment.threadTitle ?? comment.authorName,
                comment.provider?.name ?? "-",
                comment.body,
              ]),
              "(none)",
            )}`,
          ].join("\n\n");
        });
      },
    }),
  };
}
