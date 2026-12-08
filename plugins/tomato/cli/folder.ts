import { cliCommand } from "@get-bb/plugin-sdk";
import { publishProjectsChanged } from "../api";
import { tasksRpcContract, type Folder } from "../shared/contract";
import { table } from "./format";
import {
  JSON_OPTION,
  CliError,
  guard,
  groupCommand,
  type CliEnv,
} from "./common";
import { resolveFolder } from "./resolve";

export function folderCommands({ bb, store, domain }: CliEnv) {
  return {
    folder: groupCommand(
      "folder",
      "Create, list, update, or delete project folders",
      [
        ["create", "Create a folder"],
        ["list", "List folders"],
        ["update", "Rename or move a folder"],
        ["delete", "Delete a folder, keeping its contents"],
      ],
    ),
    "folder create": cliCommand({
      summary: "Create a project folder",
      options: {
        name: {
          type: "string",
          required: true,
          description: "Folder name",
        },
        parent: {
          type: "string",
          placeholder: "id-or-name",
          description: "Parent folder id or name",
        },
        json: JSON_OPTION,
      },
      unexpectedPositionalHint: "the folder name belongs in --name <name>.",
      run(input) {
        return guard(async () => {
          const parentAddress = input.options.parent;
          const parent = parentAddress
            ? await resolveFolder(domain, parentAddress)
            : undefined;
          const result = tasksRpcContract.createFolder.output.parse(
            await domain.createFolder(
              tasksRpcContract.createFolder.input.parse({
                name: input.options.name,
                parentFolderId: parent?.id ?? null,
              }),
            ),
          );
          return input.options.json
            ? JSON.stringify(result)
            : `Created folder ${result.folder.name}  ${result.folder.id}`;
        });
      },
    }),
    "folder list": cliCommand({
      summary: "List project folders",
      options: { json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const result = tasksRpcContract.listFolders.output.parse(
            await domain.listFolders(
              tasksRpcContract.listFolders.input.parse(null),
            ),
          );
          const names = new Map(
            result.folders.map((folder) => [folder.id, folder.name]),
          );
          return input.options.json
            ? JSON.stringify(result)
            : table(
                ["NAME", "PARENT", "ID"],
                result.folders.map((folder) => [
                  folder.name,
                  folder.parentFolderId
                    ? (names.get(folder.parentFolderId) ??
                      folder.parentFolderId)
                    : "-",
                  folder.id,
                ]),
                "No folders.",
              );
        });
      },
    }),
    "folder update": cliCommand({
      summary: "Rename or move a project folder",
      positionals: [
        {
          name: "id-or-name",
          description: "Folder id or its unique name",
          required: true,
        },
      ],
      options: {
        name: { type: "string", description: "New folder name" },
        parent: {
          type: "string",
          placeholder: "id-or-name",
          description: "New parent folder id or name",
        },
        "no-parent": {
          type: "boolean",
          description: "Move the folder to the top level",
        },
        json: JSON_OPTION,
      },
      constraints: [{ kind: "at-most-one", options: ["parent", "no-parent"] }],
      run(input) {
        return guard(async () => {
          const folder = await resolveFolder(
            domain,
            input.positionals["id-or-name"],
          );
          const parentAddress = input.options.parent;
          const noParent = input.options["no-parent"];
          const name = input.options.name;
          if (name === undefined && parentAddress === undefined && !noParent) {
            throw new CliError("no folder changes were provided", {
              code: "no_changes",
            });
          }
          const parent = parentAddress
            ? await resolveFolder(domain, parentAddress)
            : null;
          const renameInput =
            name === undefined
              ? undefined
              : tasksRpcContract.renameFolder.input.parse({
                  folderId: folder.id,
                  name,
                });
          const moveInput =
            parentAddress === undefined && !noParent
              ? undefined
              : tasksRpcContract.moveFolder.input.parse({
                  folderId: folder.id,
                  parentFolderId: parent?.id ?? null,
                });
          const updated = store.transaction(() =>
            store.tasks.updateFolder(folder.id, {
              name: renameInput?.name,
              parentFolderId: moveInput?.parentFolderId,
            }),
          );
          publishProjectsChanged(bb, null);
          return input.options.json
            ? JSON.stringify({ folder: updated })
            : `Updated folder ${updated.name}  ${updated.id}`;
        });
      },
    }),
    "folder delete": cliCommand({
      summary: "Delete a folder and unfile its contents",
      description:
        "Deleting a folder moves its projects and subfolders to the top level. No tasks are deleted.",
      positionals: [
        {
          name: "id-or-name",
          description: "Folder id or its unique name",
          required: true,
        },
      ],
      options: { json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const address = input.positionals["id-or-name"];
          const folder = await resolveFolder(domain, address);
          const result = tasksRpcContract.deleteFolder.output.parse(
            await domain.deleteFolder(
              tasksRpcContract.deleteFolder.input.parse({
                folderId: folder.id,
              }),
            ),
          );
          if (!result.deleted) {
            throw new CliError(
              `folder not found: ${address} (it was deleted by another client)`,
              { code: "folder_not_found" },
            );
          }
          if (input.options.json) {
            return JSON.stringify({ ...result, folder });
          }
          const projectCount = result.movedProjectIds.length;
          const folderCount = result.movedFolderIds.length;
          const moved = [
            projectCount > 0
              ? `${projectCount} project${projectCount > 1 ? "s" : ""}`
              : null,
            folderCount > 0
              ? `${folderCount} subfolder${folderCount > 1 ? "s" : ""}`
              : null,
          ].filter((part) => part !== null);
          return moved.length === 0
            ? `Deleted folder ${folder.name}`
            : `Deleted folder ${folder.name}; ${moved.join(" and ")} moved to the top level. No tasks were deleted.`;
        });
      },
    }),
  };
}
