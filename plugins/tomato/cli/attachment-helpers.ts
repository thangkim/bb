import { type AttachmentOwner } from "../attachments";
import { type TasksStore } from "../db";
import {
  tasksRpcContract,
  ULID_PATTERN,
  type Attachment,
  type Project,
} from "../shared/contract";
import { bytes, table } from "./format";
import { type TasksDomain, CliError } from "./common";
import { resolveProject, resolveTask } from "./resolve";

export const PROJECT_ATTACHMENT_OPTION = {
  type: "string",
  placeholder: "prefix-or-id",
  description: "Project prefix such as ABC or its ULID, instead of a task",
} as const;

export async function resolveAttachmentOwner(
  domain: TasksDomain,
  store: TasksStore,
  ownerAddress: string | undefined,
  projectAddress: string | undefined,
): Promise<AttachmentOwner> {
  if (projectAddress !== undefined) {
    if (ownerAddress !== undefined) {
      throw new CliError(
        "pass either a task key, a comment id, or --project, not more than one",
        { code: "attachment_owner_conflict" },
      );
    }
    return { projectId: (await resolveProject(domain, projectAddress)).id };
  }
  if (ownerAddress === undefined) {
    throw new CliError("pass a task key, a comment id, or --project", {
      code: "attachment_owner_missing",
    });
  }
  const normalizedOwner = ownerAddress.trim().toUpperCase();
  if (!ULID_PATTERN.test(normalizedOwner)) {
    return { taskId: (await resolveTask(domain, ownerAddress)).id };
  }
  const comment = store.getComment(normalizedOwner);
  if (!comment) {
    throw new CliError(`comment not found: ${ownerAddress}`, {
      code: "comment_not_found",
    });
  }
  return { commentId: comment.id };
}

export function attachmentTable(attachments: readonly Attachment[]): string {
  return table(
    ["ID", "NAME", "TYPE", "SIZE"],
    attachments.map((attachment) => [
      attachment.id,
      attachment.fileName,
      attachment.mime,
      bytes(attachment.sizeBytes),
    ]),
    "No attachments.",
  );
}

export async function listTaskAttachments(
  domain: TasksDomain,
  taskId: string,
  comments: readonly { id: string }[],
): Promise<Attachment[]> {
  const attachments = [
    ...tasksRpcContract.listAttachments.output.parse(
      await domain.listAttachments(
        tasksRpcContract.listAttachments.input.parse({ taskId }),
      ),
    ).attachments,
  ];
  for (const comment of comments) {
    attachments.push(
      ...tasksRpcContract.listAttachments.output.parse(
        await domain.listAttachments(
          tasksRpcContract.listAttachments.input.parse({
            commentId: comment.id,
          }),
        ),
      ).attachments,
    );
  }
  return attachments;
}
