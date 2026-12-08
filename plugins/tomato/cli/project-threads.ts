import { cliCommand } from "@get-bb/plugin-sdk";
import { delegationRpcContract } from "../delegate/contract";
import { handlers as delegationHandlers } from "../delegate";
import { tasksRpcContract } from "../shared/contract";
import { table } from "./format";
import {
  JSON_OPTION,
  guard,
  resolveInvokingThreadId,
  type CliEnv,
} from "./common";
import { resolveProject, resolvePreset, listPresets } from "./resolve";

export function projectThreadCommands({ bb, store, domain }: CliEnv) {
  return {
    "project dispatch": cliCommand({
      summary: "Start a new agent thread for a whole project",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: {
        preset: {
          type: "string",
          required: true,
          placeholder: "name-or-id",
          description:
            "Dispatch preset name or id; run bb tomato preset list to see them",
        },
        instructions: {
          type: "string",
          placeholder: "text",
          aliases: ["extra-instructions"],
          description: "Extra instructions for this dispatch only",
        },
        json: JSON_OPTION,
      },
      run(input) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const preset = resolvePreset(
            await listPresets(domain),
            input.options.preset,
          );
          const result = delegationRpcContract.delegateProject.output.parse(
            await delegationHandlers(bb, store).delegateProject(
              delegationRpcContract.delegateProject.input.parse({
                projectId: project.id,
                presetId: preset.id,
                extraInstructions: input.options.instructions,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ project, preset, ...result })
            : result.threadId;
        });
      },
    }),

    "project attach": cliCommand({
      summary: "Attach an existing agent thread to a project",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: {
        thread: {
          type: "string",
          placeholder: "thread-id",
          aliases: ["thread-id"],
          description:
            "Thread to attach; defaults to BB_THREAD_ID or the invoking thread",
        },
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const threadId = resolveInvokingThreadId(input.options.thread, ctx);
          const result =
            delegationRpcContract.projectThreadsAttach.output.parse(
              await delegationHandlers(bb, store).projectThreadsAttach(
                delegationRpcContract.projectThreadsAttach.input.parse({
                  projectId: project.id,
                  threadId,
                }),
              ),
            );
          return input.options.json
            ? JSON.stringify({ project, ...result })
            : `Attached ${result.threadId} to ${project.prefix}`;
        });
      },
    }),

    "project detach": cliCommand({
      summary: "Detach an agent thread from a project",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: {
        thread: {
          type: "string",
          placeholder: "thread-id",
          aliases: ["thread-id"],
          description:
            "Thread to detach; defaults to BB_THREAD_ID or the invoking thread",
        },
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const threadId = resolveInvokingThreadId(input.options.thread, ctx);
          const result =
            delegationRpcContract.projectThreadsDetach.output.parse(
              await delegationHandlers(bb, store).projectThreadsDetach(
                delegationRpcContract.projectThreadsDetach.input.parse({
                  projectId: project.id,
                  threadId,
                }),
              ),
            );
          return input.options.json
            ? JSON.stringify({ project, ...result })
            : `Detached ${result.threadId} from ${project.prefix}`;
        });
      },
    }),

    "project threads": cliCommand({
      summary: "List agent threads attached to a project",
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
          const result = tasksRpcContract.listProjectThreads.output.parse(
            await domain.listProjectThreads(
              tasksRpcContract.listProjectThreads.input.parse({
                projectId: project.id,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ project, projectThreads: result.projectThreads })
            : table(
                ["THREAD", "TITLE", "ATTACHED"],
                result.projectThreads.map((thread) => [
                  thread.threadId,
                  thread.title,
                  thread.attachedAt,
                ]),
                "No attached threads.",
              );
        });
      },
    }),

    "project reorder-thread": cliCommand({
      summary: "Change an attached thread's place in a project's thread list",
      description:
        "Pass --after or --before another thread attached to the same project. With neither, the thread moves to the end of the list.",
      positionals: [
        {
          name: "prefix-or-id",
          description: "Tracker project prefix such as ABC, or its ULID",
          required: true,
        },
      ],
      options: {
        thread: {
          type: "string",
          placeholder: "thread-id",
          aliases: ["thread-id"],
          description:
            "Thread to move; defaults to BB_THREAD_ID or the invoking thread",
        },
        after: {
          type: "string",
          placeholder: "thread-id",
          description: "Place directly after this attached thread",
        },
        before: {
          type: "string",
          placeholder: "thread-id",
          description: "Place directly before this attached thread",
        },
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const project = await resolveProject(
            domain,
            input.positionals["prefix-or-id"],
          );
          const threadId = resolveInvokingThreadId(input.options.thread, ctx);
          const { projectThread } =
            tasksRpcContract.reorderProjectThread.output.parse(
              await domain.reorderProjectThread(
                tasksRpcContract.reorderProjectThread.input.parse({
                  projectId: project.id,
                  threadId,
                  beforeThreadId: input.options.after ?? null,
                  afterThreadId: input.options.before ?? null,
                }),
              ),
            );
          return input.options.json
            ? JSON.stringify({ project, projectThread })
            : `Reordered ${projectThread.threadId} in ${project.prefix}`;
        });
      },
    }),
  };
}
