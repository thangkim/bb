import { type BbPluginApi, defineCli, cliCommand } from "@get-bb/plugin-sdk";
import { registerHandlers, type TasksApiStore } from "../api";
import { projectCommands } from "./project";
import { projectThreadCommands } from "./project-threads";
import { folderCommands } from "./folder";
import { taskCommands } from "./task";
import { taskEditCommands } from "./task-edit";
import { labelCommands } from "./label";
import { attachmentCommands } from "./attachment";
import { presetCommands } from "./preset";
import { threadCommands } from "./thread";
import { seedCommands } from "./seed-command";
import { JSON_OPTION, type PluginStatus } from "./common";

export function registerTasksCli(
  bb: BbPluginApi,
  store: TasksApiStore,
  status: PluginStatus,
): void {
  const domain = registerHandlers(bb, store);
  const env = { bb, store, domain };
  bb.cli.register(
    defineCli({
      name: "tomato",
      summary:
        "Create and manage task-tracker projects, tasks, labels, and comments",
      description:
        "Tasks are addressed by key (ABC-12) or ULID. --project takes a tracker project prefix or id, never a bb project id (proj_...).",
      commands: {
        status: cliCommand({
          summary: "Show the Tomato plugin name and version",
          description:
            "Plugin health only. Projects carry the workflow status (bb tomato project update <prefix> --status <status>); tasks are todo or done (bb tomato update <key-or-id> --status done).",
          options: { json: JSON_OPTION },
          run(input) {
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify(status)
                : `${status.name} ${status.version}`,
            };
          },
        }),
        ...projectCommands(env),
        ...projectThreadCommands(env),
        ...folderCommands(env),
        ...taskCommands(env),
        ...taskEditCommands(env),
        ...labelCommands(env),
        ...attachmentCommands(env),
        ...presetCommands(env),
        ...threadCommands(env),
        ...seedCommands(env),
      },
    }),
  );
}
