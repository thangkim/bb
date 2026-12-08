import { cliCommand } from "@get-bb/plugin-sdk";
import { delegationRpcContract } from "../delegate/contract";
import { handlers as delegationHandlers } from "../delegate";
import { tasksRpcContract } from "../shared/contract";
import { table } from "./format";
import {
  JSON_OPTION,
  KEY_POSITIONAL,
  guard,
  resolveInvokingThreadId,
  type CliEnv,
} from "./common";
import { resolveTask, resolvePreset, listPresets } from "./resolve";

export function threadCommands({ bb, store, domain }: CliEnv) {
  return {
    dispatch: cliCommand({
      summary: "Dispatch a task to a new agent thread",
      aliases: ["delegate"],
      suggestFor: ["start", "run", "spawn"],
      positionals: [KEY_POSITIONAL],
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
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const preset = resolvePreset(
            await listPresets(domain),
            input.options.preset,
          );
          const result = delegationRpcContract.delegate.output.parse(
            await delegationHandlers(bb, store).delegate(
              delegationRpcContract.delegate.input.parse({
                taskId: task.id,
                presetId: preset.id,
                extraInstructions: input.options.instructions,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ task, preset, ...result })
            : result.threadId;
        });
      },
    }),

    attach: cliCommand({
      summary: "Attach an existing agent thread to a task",
      positionals: [KEY_POSITIONAL],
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
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const threadId = resolveInvokingThreadId(input.options.thread, ctx);
          const result = delegationRpcContract.taskThreadsAttach.output.parse(
            await delegationHandlers(bb, store).taskThreadsAttach(
              delegationRpcContract.taskThreadsAttach.input.parse({
                taskId: task.id,
                threadId,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ task, ...result })
            : `Attached ${result.threadId} to ${task.key}`;
        });
      },
    }),

    detach: cliCommand({
      summary: "Detach an agent thread from a task",
      positionals: [KEY_POSITIONAL],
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
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const threadId = resolveInvokingThreadId(input.options.thread, ctx);
          const result = delegationRpcContract.taskThreadsDetach.output.parse(
            await delegationHandlers(bb, store).taskThreadsDetach(
              delegationRpcContract.taskThreadsDetach.input.parse({
                taskId: task.id,
                threadId,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ task, ...result })
            : `Detached ${result.threadId} from ${task.key}`;
        });
      },
    }),

    threads: cliCommand({
      summary: "List agent threads attached to a task",
      positionals: [KEY_POSITIONAL],
      options: { json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const task = await resolveTask(
            domain,
            input.positionals["key-or-id"],
          );
          const result = tasksRpcContract.listTaskThreads.output.parse(
            await domain.listTaskThreads(
              tasksRpcContract.listTaskThreads.input.parse({
                taskId: task.id,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ task, taskThreads: result.taskThreads })
            : table(
                ["THREAD", "STATUS", "PRESET", "TITLE"],
                result.taskThreads.map((thread) => [
                  thread.threadId,
                  thread.liveStatus,
                  thread.presetName,
                  thread.title,
                ]),
                "No attached threads.",
              );
        });
      },
    }),

    links: cliCommand({
      summary: "List the tasks and projects a thread is attached to",
      options: {
        thread: {
          type: "string",
          placeholder: "thread-id",
          aliases: ["thread-id"],
          description:
            "Thread to look up; defaults to BB_THREAD_ID or the invoking thread",
        },
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const threadId = resolveInvokingThreadId(input.options.thread, ctx);
          const result = tasksRpcContract.listThreadLinks.output.parse(
            await domain.listThreadLinks(
              tasksRpcContract.listThreadLinks.input.parse({ threadId }),
            ),
          );
          return input.options.json
            ? JSON.stringify({ threadId, ...result })
            : table(
                ["KIND", "KEY", "TITLE"],
                [
                  ...result.projects.map((project) => [
                    "project",
                    project.prefix,
                    project.name,
                  ]),
                  ...result.tasks.map((task) => ["task", task.key, task.title]),
                ],
                "Not attached to any task or project.",
              );
        });
      },
    }),
  };
}
