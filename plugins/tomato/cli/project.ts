import { cliCommand } from "@get-bb/plugin-sdk";
import { publishProjectsChanged } from "../api";
import { briefText, updateProjectBrief } from "../brief";
import { BRIEF_TEXT_SECTIONS } from "../brief/brief";
import {
  tasksRpcContract,
  PRIORITIES,
  PROJECT_STATUSES,
  type Folder,
  type Project,
  type Task,
} from "../shared/contract";
import { detail, table } from "./format";
import {
  JSON_OPTION,
  CliError,
  guard,
  taskAuthor,
  groupCommand,
  type CliEnv,
} from "./common";
import {
  listProjects,
  resolveProject,
  resolveFolder,
  listAllTasks,
} from "./resolve";
import {
  DEFAULT_PROJECT_COLOR,
  normalizePrefix,
  derivePrefix,
  projectSummaries,
  projectProgress,
  projectTable,
} from "./project-helpers";

export function projectCommands({ bb, store, domain }: CliEnv) {
  return {
    project: groupCommand(
      "project",
      "Create, list, show, or update tracker projects",
      [
        ["create", "Create a tracker project"],
        ["list", "List tracker projects"],
        ["show", "Show one tracker project"],
        ["update", "Change a project's status, priority, due date, or details"],
        ["move", "Move a project to a status column and position"],
        ["complete", "Mark a project and all of its open tasks done"],
        ["brief", "Show or update a project's brief and decisions"],
        ["dispatch", "Start a new agent thread for a whole project"],
        ["attach", "Attach an existing agent thread to a project"],
        ["detach", "Detach an agent thread from a project"],
        ["threads", "List agent threads attached to a project"],
        [
          "reorder-thread",
          "Change an attached thread's place in a project's thread list",
        ],
      ],
    ),
    "project create": cliCommand({
      summary: "Create a tracker project",
      options: {
        name: {
          type: "string",
          required: true,
          description: "Human-readable project name",
        },
        prefix: {
          type: "string",
          placeholder: "PREFIX",
          description:
            "Task key prefix: uppercase letters and digits, starts with a letter, at most 10 characters (derived from --name when omitted)",
        },
        folder: {
          type: "string",
          placeholder: "id-or-name",
          description: "Folder that holds the project",
        },
        "link-bb-project": {
          type: "string",
          placeholder: "proj_id",
          aliases: ["bb-project", "link-project"],
          description:
            "bb project id (proj_...) whose threads track this tracker project",
        },
        color: {
          type: "string",
          default: DEFAULT_PROJECT_COLOR,
          description: "Accent color name",
        },
        status: {
          type: "enum",
          values: PROJECT_STATUSES,
          default: "todo",
          aliases: ["state"],
          description: "Workflow status",
        },
        priority: {
          type: "enum",
          values: PRIORITIES,
          default: "none",
          description: "Project priority",
        },
        due: {
          type: "string",
          placeholder: "YYYY-MM-DD",
          aliases: ["due-date"],
          description: "Due date as a calendar date, YYYY-MM-DD",
        },
        description: {
          type: "string",
          placeholder: "markdown",
          description: "Markdown description",
        },
        json: JSON_OPTION,
      },
      unexpectedPositionalHint: "the project name belongs in --name <name>.",
      run(input) {
        return guard(async () => {
          const name = input.options.name;
          const projects = await listProjects(domain);
          const folderAddress = input.options.folder;
          const folder = folderAddress
            ? await resolveFolder(domain, folderAddress)
            : undefined;
          const result = tasksRpcContract.createProject.output.parse(
            await domain.createProject(
              tasksRpcContract.createProject.input.parse({
                name,
                prefix: input.options.prefix
                  ? normalizePrefix(input.options.prefix)
                  : derivePrefix(name, projects),
                color: input.options.color,
                folderId: folder?.id ?? null,
                linkedBbProjectId: input.options["link-bb-project"] ?? null,
                status: input.options.status,
                priority: input.options.priority,
                dueDate: input.options.due ?? null,
                description: input.options.description ?? "",
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify(result)
            : `Created project ${result.project.prefix}  ${result.project.name}`;
        });
      },
    }),
    "project list": cliCommand({
      summary: "List tracker projects",
      options: { json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const projects = await listProjects(domain);
          const folders = tasksRpcContract.listFolders.output.parse(
            await domain.listFolders(
              tasksRpcContract.listFolders.input.parse(null),
            ),
          ).folders;
          const summaries = await projectSummaries(domain);
          return input.options.json
            ? JSON.stringify({
                projects: projects.map((project) => {
                  const summary = summaries.get(project.id);
                  return {
                    ...project,
                    taskCount: summary?.taskCount ?? 0,
                    doneTaskCount: summary?.doneTaskCount ?? 0,
                  };
                }),
              })
            : projectTable(projects, folders, summaries);
        });
      },
    }),
    "project show": cliCommand({
      summary: "Show one tracker project",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: { json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const folder = project.folderId
            ? await resolveFolder(domain, project.folderId)
            : null;
          const summary = (await projectSummaries(domain)).get(project.id);
          const tasks = await listAllTasks(
            domain,
            tasksRpcContract.listTasks.input.parse({
              projectId: project.id,
            }),
          );
          if (input.options.json) {
            return JSON.stringify({ project, folder, tasks });
          }
          return [
            detail([
              ["Project", `${project.prefix} — ${project.name}`],
              ["ID", project.id],
              ["Status", project.status],
              ["Priority", project.priority],
              ["Due", project.dueDate ?? "-"],
              ["Progress", projectProgress(summary)],
              ["Color", project.color],
              ["Folder", folder?.name ?? "-"],
              ["BB project", project.linkedBbProjectId ?? "-"],
              ["Next task", `${project.prefix}-${project.nextTaskNumber}`],
              ["Created", project.createdAt],
            ]),
            `Description\n${project.description || "(none)"}`,
            `Tasks\n${table(
              ["DONE", "KEY", "DUE", "TITLE"],
              tasks.map((task) => [
                task.status === "done" ? "x" : " ",
                task.key,
                task.dueDate ?? "-",
                task.title,
              ]),
              "(none)",
            )}`,
          ].join("\n\n");
        });
      },
    }),
    "project update": cliCommand({
      summary:
        "Change a tracker project's status, priority, due date, description, name, color, folder, or bb link",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: {
        name: { type: "string", description: "New project name" },
        color: { type: "string", description: "New accent color name" },
        folder: {
          type: "string",
          placeholder: "id-or-name",
          description: "Folder that holds the project",
        },
        "no-folder": {
          type: "boolean",
          description: "Move the project to the top level",
        },
        "link-bb-project": {
          type: "string",
          placeholder: "proj_id",
          aliases: ["bb-project", "link-project"],
          description: "bb project id (proj_...) to link",
        },
        "unlink-bb-project": {
          type: "boolean",
          description: "Remove the bb project link",
        },
        "rename-prefix": {
          type: "string",
          placeholder: "PREFIX",
          description: "New task key prefix; existing task keys are rewritten",
        },
        status: {
          type: "enum",
          values: PROJECT_STATUSES,
          aliases: ["state"],
          description:
            "New workflow status; the project moves to the end of that column",
        },
        priority: {
          type: "enum",
          values: PRIORITIES,
          description: "New priority",
        },
        due: {
          type: "string",
          placeholder: "YYYY-MM-DD",
          aliases: ["due-date"],
          description: "New due date as a calendar date, YYYY-MM-DD",
        },
        "no-due": { type: "boolean", description: "Clear the due date" },
        description: {
          type: "string",
          placeholder: "markdown",
          description: "Replacement markdown description",
        },
        json: JSON_OPTION,
      },
      constraints: [
        { kind: "at-most-one", options: ["due", "no-due"] },
        { kind: "at-most-one", options: ["folder", "no-folder"] },
        {
          kind: "at-most-one",
          options: ["link-bb-project", "unlink-bb-project"],
        },
      ],
      run(input) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const folderAddress = input.options.folder;
          const folder = folderAddress
            ? await resolveFolder(domain, folderAddress)
            : undefined;
          const changes = {
            name: input.options.name,
            color: input.options.color,
            folderId: input.options["no-folder"] ? null : folder?.id,
            linkedBbProjectId: input.options["unlink-bb-project"]
              ? null
              : input.options["link-bb-project"],
            status: input.options.status,
            priority: input.options.priority,
            dueDate: input.options["no-due"] ? null : input.options.due,
            description: input.options.description,
          };
          const renamePrefix = input.options["rename-prefix"];
          const hasFieldChanges = Object.values(changes).some(
            (value) => value !== undefined,
          );
          if (renamePrefix === undefined && !hasFieldChanges) {
            throw new CliError("no project changes were provided", {
              code: "no_changes",
            });
          }
          const renameInput =
            renamePrefix === undefined
              ? undefined
              : tasksRpcContract.renameProjectPrefix.input.parse({
                  projectId: project.id,
                  prefix: normalizePrefix(renamePrefix),
                });
          const updateInput = hasFieldChanges
            ? tasksRpcContract.updateProject.input.parse({
                projectId: project.id,
                ...changes,
              })
            : undefined;
          if (
            renameInput &&
            store.projectPrefixExists(renameInput.prefix, project.id)
          ) {
            throw new CliError(
              `Project prefix is already in use: ${renameInput.prefix}`,
            );
          }
          const updated = store.transaction(() =>
            store.tasks.updateProject(project.id, {
              prefix: renameInput?.prefix,
              name: updateInput?.name,
              color: updateInput?.color,
              folderId: updateInput?.folderId,
              linkedBbProjectId: updateInput?.linkedBbProjectId,
              status: updateInput?.status,
              priority: updateInput?.priority,
              dueDate: updateInput?.dueDate,
              description: updateInput?.description,
            }),
          );
          publishProjectsChanged(bb, updated.id);
          return input.options.json
            ? JSON.stringify({ project: updated })
            : `Updated project ${updated.prefix}  ${updated.name}`;
        });
      },
    }),
    "project complete": cliCommand({
      summary: "Mark a tracker project done and finish every open task in it",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: { json: JSON_OPTION },
      run(input, ctx) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const result = tasksRpcContract.completeProject.output.parse(
            await domain.completeProject(
              tasksRpcContract.completeProject.input.parse({
                projectId: project.id,
                authorName: taskAuthor(ctx),
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify(result)
            : `Completed project ${result.project.prefix} and ${result.completedTaskIds.length} open task(s)`;
        });
      },
    }),
    "project brief": cliCommand({
      summary:
        "Show a project's brief, or update its Problem, Context, Priority, Solution, and Decisions",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: {
        problem: { type: "string", description: "New Problem section" },
        context: { type: "string", description: "New Context section" },
        "priority-note": {
          type: "string",
          description:
            "New Priority section; set the priority field with project update --priority",
        },
        solution: { type: "string", description: "New Solution section" },
        clear: {
          type: "enum",
          values: BRIEF_TEXT_SECTIONS,
          repeatable: true,
          split: ",",
          placeholder: "section",
          description: "Remove these sections; repeat or comma-separate",
        },
        "add-decision": {
          type: "string",
          repeatable: true,
          placeholder: "text",
          description: "Add a decision; repeat for several",
        },
        "remove-decision": {
          type: "string",
          repeatable: true,
          placeholder: "match",
          description:
            "Delete a decision by its text, a unique part of it, or its number; repeat for several",
        },
        json: JSON_OPTION,
      },
      run(input) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const options = input.options;
          const cleared = new Set(options.clear ?? []);
          const sections = {
            problem: cleared.has("problem") ? null : options.problem,
            context: cleared.has("context") ? null : options.context,
            priority: cleared.has("priority") ? null : options["priority-note"],
            solution: cleared.has("solution") ? null : options.solution,
          };
          const addDecisions = options["add-decision"] ?? [];
          const removeDecisions = options["remove-decision"] ?? [];
          const updating =
            Object.values(sections).some((value) => value !== undefined) ||
            addDecisions.length + removeDecisions.length > 0;
          if (!updating) {
            return options.json
              ? JSON.stringify({ project })
              : briefText(project);
          }
          const result = updateProjectBrief(
            bb,
            store,
            project.id,
            { sections, addDecisions, removeDecisions },
            undefined,
          );
          if (options.json) return JSON.stringify(result);
          return result.changes.length === 0
            ? `No changes to the ${result.project.prefix} brief`
            : [
                `Updated the ${result.project.prefix} brief:`,
                ...result.changes.map((line) => `- ${line}`),
              ].join("\n");
        });
      },
    }),
    "project move": cliCommand({
      summary:
        "Move a project to a status column, optionally between two neighbors",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: {
        status: {
          type: "enum",
          values: PROJECT_STATUSES,
          required: true,
          aliases: ["state"],
          description: "Destination workflow status",
        },
        after: {
          type: "string",
          placeholder: "prefix-or-id",
          description:
            "Place directly after this project in the destination column",
        },
        before: {
          type: "string",
          placeholder: "prefix-or-id",
          description:
            "Place directly before this project in the destination column",
        },
        json: JSON_OPTION,
      },
      run(input) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const after = input.options.after
            ? await resolveProject(domain, input.options.after)
            : null;
          const before = input.options.before
            ? await resolveProject(domain, input.options.before)
            : null;
          const { project: moved } = tasksRpcContract.moveProject.output.parse(
            await domain.moveProject(
              tasksRpcContract.moveProject.input.parse({
                projectId: project.id,
                status: input.options.status,
                beforeProjectId: after?.id ?? null,
                afterProjectId: before?.id ?? null,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ project: moved })
            : `Moved project ${moved.prefix} to ${moved.status}`;
        });
      },
    }),
  };
}
