import { resolve } from "node:path";
import { cliCommand } from "@get-bb/plugin-sdk";
import {
  publishAttachmentChanged,
  readAttachmentContent,
  saveAttachmentFromBytes,
} from "../attachments";
import {
  tasksRpcContract,
  type Attachment,
  type Task,
} from "../shared/contract";
import { attachmentDownloadUrl } from "../shared/attachments";
import {
  JSON_OPTION,
  MACHINE_OPTION,
  CliError,
  guard,
  groupCommand,
  type CliEnv,
} from "./common";
import {
  resolveClientHostId,
  readAttachmentSource,
  writeClientFile,
  attachmentFileName,
} from "./client-files";
import { resolveProject, resolveTask } from "./resolve";
import {
  PROJECT_ATTACHMENT_OPTION,
  resolveAttachmentOwner,
  attachmentTable,
  listTaskAttachments,
} from "./attachment-helpers";

export function attachmentCommands({ bb, store, domain }: CliEnv) {
  return {
    attachment: groupCommand(
      "attachment",
      "Add, download, list, or remove project and task attachments",
      [
        ["add", "Attach a file to a project, task, or comment"],
        ["get", "Download an attachment to a path"],
        ["list", "List a project's or task's attachments"],
        ["remove", "Remove an attachment"],
      ],
    ),
    "attachment add": cliCommand({
      summary: "Attach a file to a project, task, or comment",
      description:
        "Pass a task key or comment ULID, or --project for a project attachment. File paths are read from the invoking machine: the thread's machine inside an agent thread, otherwise the server's.",
      positionals: [
        {
          name: "key-or-comment-id",
          description:
            "Task key such as ABC-12, a task ULID, or a comment ULID; omit with --project",
        },
      ],
      options: {
        project: PROJECT_ATTACHMENT_OPTION,
        file: {
          type: "string",
          required: true,
          placeholder: "path",
          aliases: ["path", "attach"],
          description: "Source file to upload, at most 25 MB",
        },
        name: {
          type: "string",
          description: "Stored file name; defaults to the source basename",
        },
        machine: MACHINE_OPTION,
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const sourcePath = resolve(
            ctx.cwd ?? process.cwd(),
            input.options.file,
          );
          const owner = await resolveAttachmentOwner(
            domain,
            store.tasks,
            input.positionals["key-or-comment-id"],
            input.options.project,
          );
          const clientHostId = await resolveClientHostId(
            bb,
            domain,
            input.options.machine,
            ctx,
          );
          const content = await readAttachmentSource(
            bb,
            clientHostId,
            sourcePath,
          );
          const attachment = await saveAttachmentFromBytes(
            store.tasks,
            content,
            {
              ...owner,
              fileName: input.options.name ?? attachmentFileName(sourcePath),
            },
          );
          publishAttachmentChanged(bb, store.tasks, attachment);
          return input.options.json
            ? JSON.stringify({
                attachment,
                url: attachmentDownloadUrl(attachment.id),
              })
            : `Added attachment ${attachment.fileName}  ${attachment.id}`;
        });
      },
    }),
    "attachment get": cliCommand({
      summary: "Download an attachment to a path",
      description:
        "The file is written on the invoking machine: the thread's machine inside an agent thread, otherwise the server's.",
      positionals: [
        {
          name: "attachment-id",
          description: "Attachment ULID from bb tomato attachment list",
          required: true,
        },
      ],
      options: {
        out: {
          type: "string",
          required: true,
          placeholder: "path",
          short: "o",
          aliases: ["output", "to"],
          description:
            "Destination path; missing parent directories are created",
        },
        machine: MACHINE_OPTION,
        json: JSON_OPTION,
      },
      run(input, ctx) {
        return guard(async () => {
          const outPath = resolve(ctx.cwd ?? process.cwd(), input.options.out);
          const clientHostId = await resolveClientHostId(
            bb,
            domain,
            input.options.machine,
            ctx,
          );
          const { attachment, content } = await readAttachmentContent(
            store.tasks,
            input.positionals["attachment-id"],
          );
          await writeClientFile(bb, clientHostId, outPath, content);
          return input.options.json
            ? JSON.stringify({ attachment, out: outPath })
            : `Saved ${attachment.fileName}  ${outPath}`;
        });
      },
    }),
    "attachment list": cliCommand({
      summary: "List a project's or task's attachments",
      description:
        "A task's list includes its comments' attachments. Pass --project instead of a task key for the project's own attachments.",
      positionals: [
        {
          name: "key-or-id",
          description:
            "Task key such as ABC-12 (case-insensitive) or its ULID; omit with --project",
        },
      ],
      options: { project: PROJECT_ATTACHMENT_OPTION, json: JSON_OPTION },
      run(input) {
        return guard(async () => {
          const taskAddress = input.positionals["key-or-id"];
          if (input.options.project !== undefined) {
            if (taskAddress !== undefined) {
              throw new CliError(
                "pass either a task key or --project, not both",
                { code: "attachment_owner_conflict" },
              );
            }
            const project = await resolveProject(domain, input.options.project);
            const attachments = tasksRpcContract.listAttachments.output.parse(
              await domain.listAttachments(
                tasksRpcContract.listAttachments.input.parse({
                  projectId: project.id,
                }),
              ),
            ).attachments;
            return input.options.json
              ? JSON.stringify({ project, attachments })
              : attachmentTable(attachments);
          }
          if (taskAddress === undefined) {
            throw new CliError("pass a task key or --project", {
              code: "attachment_owner_missing",
            });
          }
          const task = await resolveTask(domain, taskAddress);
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
          return input.options.json
            ? JSON.stringify({ task, attachments })
            : attachmentTable(attachments);
        });
      },
    }),
    "attachment remove": cliCommand({
      summary: "Remove an attachment",
      positionals: [
        {
          name: "attachment-id",
          description: "Attachment ULID from bb tomato attachment list",
          required: true,
        },
      ],
      options: {
        "remove-references": {
          type: "boolean",
          description:
            "Also strip the attachment's links from the project or task description",
        },
        json: JSON_OPTION,
      },
      run(input) {
        return guard(async () => {
          const attachmentId = input.positionals["attachment-id"];
          const result = tasksRpcContract.deleteAttachment.output.parse(
            await domain.deleteAttachment(
              tasksRpcContract.deleteAttachment.input.parse({
                attachmentId: attachmentId.trim(),
                removeDescriptionReferences: input.options["remove-references"],
              }),
            ),
          );
          if (!result.ok) throw new CliError(result.error.message);
          if (!result.deleted) {
            throw new CliError(`attachment not found: ${attachmentId}`, {
              code: "attachment_not_found",
            });
          }
          return input.options.json
            ? JSON.stringify({
                deleted: true,
                attachment: result.attachment,
              })
            : `Removed attachment ${result.attachment.fileName}  ${result.attachment.id}`;
        });
      },
    }),
  };
}
