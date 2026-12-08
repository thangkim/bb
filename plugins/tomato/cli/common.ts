import {
  PluginCliError,
  cliCommand,
  type BbPluginApi,
  type PluginCliContext,
  type PluginCliResult,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import { registerHandlers, type TasksApiStore } from "../api";
import { type Task, type TaskMutationResult } from "../shared/contract";
import { errorMessage } from "../shared/errors";
import { oneLine } from "./format";

export interface CliEnv {
  bb: BbPluginApi;
  store: TasksApiStore;
  domain: TasksDomain;
}

export const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

export const MACHINE_OPTION = {
  type: "string",
  placeholder: "id-or-name",
  description:
    "Enrolled machine that owns the file paths; defaults to the invoking thread's machine, otherwise the server's",
} as const;

export const PROJECT_OPTION = {
  type: "string",
  placeholder: "prefix-or-id",
  description:
    "Tracker project prefix or id such as ABC, never a bb project id (proj_...); run bb tomato project list",
} as const;

export const REQUIRED_PROJECT_OPTION = {
  ...PROJECT_OPTION,
  description: `${PROJECT_OPTION.description} (required)`,
} as const;

export const KEY_POSITIONAL = {
  name: "key-or-id",
  description: "Task key such as ABC-12 (case-insensitive) or its ULID",
  required: true,
} as const;

export interface PluginStatus {
  name: string;
  version: string;
}

export type TasksDomain = ReturnType<typeof registerHandlers>;

export type ListTasksInput = Parameters<TasksDomain["listTasks"]>[0];

export class CliError extends PluginCliError {
  constructor(
    message: string,
    options?: { code?: string; hint?: string; exitCode?: number },
  ) {
    super(oneLine(message), options);
  }
}

export function friendlyError(error: unknown): string {
  if (error instanceof PluginCliError) return error.message;
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const path = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    return `${path}${issue?.message ?? "invalid input"}`;
  }
  const message = errorMessage(error);
  if (message.includes("UNIQUE constraint failed: projects.prefix")) {
    return "project prefix is already in use";
  }
  if (
    message.includes("UNIQUE constraint failed: labels.project_id, labels.name")
  ) {
    return "label name is already in use in this project";
  }
  return message;
}

export async function guard(
  action: () => Promise<string | PluginCliResult>,
): Promise<PluginCliResult> {
  try {
    const result = await action();
    return typeof result === "string"
      ? { exitCode: 0, stdout: result }
      : result;
  } catch (error) {
    if (error instanceof PluginCliError) throw error;
    throw new CliError(friendlyError(error));
  }
}

export function unwrapTask(result: TaskMutationResult): Task {
  if (!result.ok) throw new CliError(result.error.message);
  return result.task;
}

export function taskAuthor(ctx: PluginCliContext): string {
  return ctx.threadId ? `agent (${ctx.threadId})` : "cli";
}

export function resolveInvokingThreadId(
  thread: string | undefined,
  ctx: PluginCliContext,
): string {
  const threadId = thread ?? process.env.BB_THREAD_ID ?? ctx.threadId;
  if (!threadId) {
    throw new CliError("missing --thread and BB_THREAD_ID is not set", {
      code: "missing_required",
    });
  }
  return threadId;
}

export function groupCommand(
  group: string,
  summary: string,
  subcommands: readonly (readonly [string, string])[],
) {
  const width = Math.max(...subcommands.map(([name]) => name.length));
  return cliCommand({
    summary,
    hidden: true,
    description: [
      "Subcommands:",
      ...subcommands.map(
        ([name, text]) => `  bb tomato ${group} ${name.padEnd(width)}  ${text}`,
      ),
    ].join("\n"),
    positionals: [
      {
        name: "subcommand",
        description: `One of: ${subcommands.map(([name]) => name).join(", ")}`,
        variadic: true,
      },
    ],
    options: { json: JSON_OPTION },
    run(input) {
      const [subcommand] = input.positionals.subcommand;
      if (subcommand === undefined) return { exitCode: 1, stdout: input.help };
      throw new CliError(`unknown command: ${group} ${subcommand}`, {
        code: "unknown_command",
        hint: `run bb tomato ${group} --help for its subcommands`,
      });
    },
  });
}
