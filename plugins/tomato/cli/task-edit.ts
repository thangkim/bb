import { cliCommand } from "@get-bb/plugin-sdk";
import { createComment } from "../api";
import {
  tasksRpcContract,
  PRIORITIES,
  TASK_STATUSES,
  type Label,
} from "../shared/contract";
import {
  JSON_OPTION,
  MACHINE_OPTION,
  REQUIRED_PROJECT_OPTION,
  KEY_POSITIONAL,
  CliError,
  guard,
  unwrapTask,
  taskAuthor,
  type CliEnv,
} from "./common";
import { resolveClientHostId, readTextOption } from "./client-files";
import {
  resolveProject,
  resolveTask,
  projectLabels,
  resolveLabel,
} from "./resolve";

export function taskEditCommands({ bb, store, domain }: CliEnv) {
  return {
    update: cliCommand({
      summary: "Update task fields and labels",
      positionals: [KEY_POSITIONAL],
      options: {
        status: {
          type: "enum",
          values: TASK_STATUSES,
          aliases: ["state"],
          description:
            "done when the task's criteria are met, todo to reopen it",
        },
        priority: {
          type: "enum",
          values: PRIORITIES,
          description: "New priority",
        },
        title: {
          type: "string",
          aliases: ["name", "subject"],
          description: "New title",
        },
        description: {
          type: "string",
          placeholder: "markdown",
          aliases: ["body", "details", "text", "content"],
          description:
            "Replacement markdown description; use --description-file for long text",
        },
        "description-file": {
          type: "string",
          placeholder: "path",
          description:
            "Read the replacement description from this UTF-8 file on the invoking machine",
        },
        due: {
          type: "string",
          placeholder: "YYYY-MM-DD",
          aliases: ["due-date"],
          description: "New due date as a calendar date, YYYY-MM-DD",
        },
        "no-due": { type: "boolean", description: "Clear the due date" },
        "add-label": {
          type: "string",
          repeatable: true,
          split: ",",
          placeholder: "name",
          description: "Existing label name to add; repeat or comma-separate",
        },
        "remove-label": {
          type: "string",
          repeatable: true,
          split: ",",
          placeholder: "name",
          description: "Label name to remove; repeat or comma-separate",
        },
        machine: MACHINE_OPTION,
        json: JSON_OPTION,
      },
      constraints: [
        {
          kind: "at-most-one",
          options: ["description", "description-file"],
        },
        { kind: "at-most-one", options: ["due", "no-due"] },
        {
          kind: "requires",
          option: "machine",
          needs: ["description-file"],
        },
      ],
      run(input, ctx) {
        return guard(async () => {
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const dueDate = input.options.due;
          const noDue = input.options["no-due"];
          const descriptionFile = input.options["description-file"];
          const clientHostId =
            descriptionFile !== undefined
              ? await resolveClientHostId(
                  bb,
                  domain,
                  input.options.machine,
                  ctx,
                )
              : undefined;
          const description = await readTextOption(
            bb,
            ctx,
            clientHostId,
            input.options.description,
            descriptionFile,
          );
          const labels = await projectLabels(domain, task.projectId);
          const nextLabels = new Set(task.labelIds);
          for (const name of input.options["add-label"]) {
            nextLabels.add(resolveLabel(labels, name).id);
          }
          for (const name of input.options["remove-label"]) {
            nextLabels.delete(resolveLabel(labels, name).id);
          }
          const labelsChanged =
            input.options["add-label"].length > 0 ||
            input.options["remove-label"].length > 0;
          if (
            input.options.status === undefined &&
            input.options.priority === undefined &&
            input.options.title === undefined &&
            description === undefined &&
            dueDate === undefined &&
            !noDue &&
            !labelsChanged
          ) {
            throw new CliError("no task changes were provided", {
              code: "no_changes",
            });
          }
          const result = tasksRpcContract.updateTask.output.parse(
            await domain.updateTask(
              tasksRpcContract.updateTask.input.parse({
                taskId: task.id,
                status: input.options.status,
                priority: input.options.priority,
                title: input.options.title,
                description,
                dueDate: noDue ? null : dueDate,
                labelIds: labelsChanged ? [...nextLabels] : undefined,
                authorName: taskAuthor(ctx),
              }),
            ),
          );
          const updated = unwrapTask(result);
          return input.options.json
            ? JSON.stringify({ task: updated })
            : `Updated ${updated.key}  ${updated.title}`;
        });
      },
    }),

    move: cliCommand({
      summary: "Move a task into another tracker project",
      description:
        "The task gets the next key in the destination project (for example ABC-12 becomes XYZ-4) and keeps its comments, attachments, and attached threads. Labels that belong only to the old project are removed.",
      positionals: [KEY_POSITIONAL],
      options: {
        project: {
          ...REQUIRED_PROJECT_OPTION,
          required: true,
        },
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const project = await resolveProject(domain, input.options.project);
          const moved = unwrapTask(
            tasksRpcContract.moveTaskToProject.output.parse(
              await domain.moveTaskToProject(
                tasksRpcContract.moveTaskToProject.input.parse({
                  taskId: task.id,
                  projectId: project.id,
                  authorName: taskAuthor(ctx),
                }),
              ),
            ),
          );
          return input.options.json
            ? JSON.stringify({ task: moved, previousKey: task.key })
            : moved.key === task.key
              ? `${task.key} is already in ${project.prefix}`
              : `Moved ${task.key} to ${moved.key}  ${moved.title}`;
        });
      },
    }),

    "to-project": cliCommand({
      summary: "Convert a task into a tracker project",
      description:
        "Creates a project with the task's title, description, priority, and due date. It uses the old project's status, color, folder, and linked bb project. The task's attached threads and attachments move to the new project, then the task is deleted. Comments are appended to the project description. Labels are not carried over.",
      positionals: [KEY_POSITIONAL],
      options: { json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const result = tasksRpcContract.convertTaskToProject.output.parse(
            await domain.convertTaskToProject(
              tasksRpcContract.convertTaskToProject.input.parse({
                taskId: task.id,
              }),
            ),
          );
          if (!result.ok) throw new CliError(result.error.message);
          return input.options.json
            ? JSON.stringify({ project: result.project, previousKey: task.key })
            : `Converted ${task.key} to project ${result.project.prefix}  ${result.project.name}`;
        });
      },
    }),

    reorder: cliCommand({
      summary: "Change a task's place in its project's task list",
      description:
        "Pass --after or --before another task in the same project. With neither, the task moves to the end of the list.",
      positionals: [KEY_POSITIONAL],
      options: {
        after: {
          type: "string",
          placeholder: "key-or-id",
          description: "Place directly after this task",
        },
        before: {
          type: "string",
          placeholder: "key-or-id",
          description: "Place directly before this task",
        },
        json: JSON_OPTION,
      },
      run(input) {
        return guard(async () => {
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const after = input.options.after
            ? await resolveTask(domain, input.options.after)
            : null;
          const before = input.options.before
            ? await resolveTask(domain, input.options.before)
            : null;
          const { task: reordered } = tasksRpcContract.reorderTask.output.parse(
            await domain.reorderTask(
              tasksRpcContract.reorderTask.input.parse({
                taskId: task.id,
                beforeTaskId: after?.id ?? null,
                afterTaskId: before?.id ?? null,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ task: reordered })
            : `Reordered ${reordered.key}  ${reordered.title}`;
        });
      },
    }),

    comment: cliCommand({
      summary: "Add a markdown comment to a task",
      positionals: [KEY_POSITIONAL],
      options: {
        body: {
          type: "string",
          placeholder: "markdown",
          aliases: ["message", "text", "content"],
          description:
            "Comment markdown; use --body-file for long text (exactly one of the two)",
        },
        "body-file": {
          type: "string",
          placeholder: "path",
          description:
            "Read the comment from this UTF-8 file on the invoking machine",
        },
        author: {
          type: "string",
          placeholder: "name",
          description:
            "Display name for the comment; defaults to the invoking thread or cli",
        },
        notify: {
          type: "boolean",
          description:
            "Deliver the comment to the thread that wrote the task's latest agent reply",
        },
        machine: MACHINE_OPTION,
        json: JSON_OPTION,
      },
      constraints: [
        { kind: "exactly-one", options: ["body", "body-file"] },
        { kind: "requires", option: "machine", needs: ["body-file"] },
      ],
      run(input, ctx) {
        return guard(async () => {
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const bodyFile = input.options["body-file"];
          const clientHostId =
            bodyFile !== undefined
              ? await resolveClientHostId(
                  bb,
                  domain,
                  input.options.machine,
                  ctx,
                )
              : undefined;
          const body = await readTextOption(
            bb,
            ctx,
            clientHostId,
            input.options.body,
            bodyFile,
          );
          if (body === undefined) {
            throw new CliError("missing required --body or --body-file", {
              code: "missing_required",
            });
          }
          if (!body.trim()) {
            throw new CliError("comment body must not be blank");
          }
          const comment = await createComment(bb, store, {
            taskId: task.id,
            kind: ctx.threadId ? "agent" : "user",
            authorName: input.options.author ?? taskAuthor(ctx),
            presetName: null,
            threadId: ctx.threadId ?? null,
            body,
            notify: input.options.notify,
          });
          return input.options.json
            ? JSON.stringify({ comment })
            : `Commented on ${task.key}  ${comment.id}`;
        });
      },
    }),
  };
}
