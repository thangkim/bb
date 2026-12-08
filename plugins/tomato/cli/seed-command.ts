import { cliCommand } from "@get-bb/plugin-sdk";
import { detail } from "./format";
import { seedDemo } from "./seed";
import { JSON_OPTION, CliError, guard, type CliEnv } from "./common";

export function seedCommands({ domain }: CliEnv) {
  return {
    "seed-demo": cliCommand({
      summary: "Create sample folders, projects, labels, tasks, and comments",
      options: {
        yes: {
          type: "boolean",
          description: "Confirm writing sample data into this workspace",
        },
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          if (!input.options.yes) {
            throw new CliError(
              "seed-demo creates sample data; re-run with --yes",
              { code: "confirmation_required" },
            );
          }
          const result = await seedDemo(domain, ctx.projectId);
          return input.options.json
            ? JSON.stringify(result)
            : detail([
                ["Folders", result.foldersCreated],
                ["Projects", result.projectsCreated],
                ["Labels", result.labelsCreated],
                ["Tasks", result.tasksCreated],
                ["Comments", result.commentsCreated],
                ["BB project", result.linkedBbProjectId ?? "-"],
              ]);
        });
      },
    }),
  };
}
