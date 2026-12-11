import type {
  Attachment,
  CreateAttachmentInput,
  UpdateAttachmentInput,
} from "../types";
import type { AttachmentRow, PluginDatabase } from "../row-types";
import { nowIso, createOrValidateUlid } from "../ids";
import { requireNonEmpty, validateBlobPath } from "../validation";
import { attachmentFromRow } from "../rows";
import type { createProjectStore } from "./projects";
import type { createTaskStore } from "./tasks";
import type { createCommentStore } from "./comments";

export function createAttachmentStore(
  db: PluginDatabase,
  projectStore: Pick<ReturnType<typeof createProjectStore>, "requireProject">,
  taskStore: Pick<ReturnType<typeof createTaskStore>, "requireTask">,
  commentStore: Pick<ReturnType<typeof createCommentStore>, "requireComment">,
) {
  const { requireProject } = projectStore;
  const { requireTask } = taskStore;
  const { requireComment } = commentStore;

  const getAttachmentRow = db.prepare<[string], AttachmentRow>(
    "SELECT * FROM attachments WHERE id = ?",
  );

  function getAttachment(id: string): Attachment | undefined {
    const row = getAttachmentRow.get(id);
    return row ? attachmentFromRow(row) : undefined;
  }

  function requireAttachment(id: string): Attachment {
    const attachment = getAttachment(id);
    if (!attachment) throw new Error(`Attachment not found: ${id}`);
    return attachment;
  }

  function createAttachment(input: CreateAttachmentInput): Attachment {
    const projectId = input.projectId ?? null;
    const taskId = input.taskId ?? null;
    const commentId = input.commentId ?? null;
    if (
      [projectId, taskId, commentId].filter((id) => id !== null).length !== 1
    ) {
      throw new Error(
        "An attachment must belong to exactly one project, task, or comment",
      );
    }
    if (projectId !== null) requireProject(projectId);
    if (taskId !== null) requireTask(taskId);
    if (commentId !== null) requireComment(commentId);
    const id = createOrValidateUlid(input.id);
    db.prepare<
      [
        string,
        string | null,
        string | null,
        string | null,
        string,
        string,
        number,
        string,
        number,
        string,
      ]
    >(
      `
      INSERT INTO attachments (
        id, project_id, task_id, comment_id, file_name, mime,
        size_bytes, blob_path, is_image, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      projectId,
      taskId,
      commentId,
      requireNonEmpty(input.fileName, "Attachment fileName"),
      requireNonEmpty(input.mime, "Attachment mime"),
      input.sizeBytes,
      validateBlobPath(input.blobPath),
      input.isImage ? 1 : 0,
      nowIso(),
    );
    return requireAttachment(id);
  }

  function listAttachmentsForProject(projectId: string): Attachment[] {
    return db
      .prepare<[string], AttachmentRow>(
        `
        SELECT * FROM attachments WHERE project_id = ? ORDER BY created_at, id
      `,
      )
      .all(projectId)
      .map(attachmentFromRow);
  }

  function listAttachmentsForTask(taskId: string): Attachment[] {
    return db
      .prepare<[string], AttachmentRow>(
        `
        SELECT * FROM attachments WHERE task_id = ? ORDER BY created_at, id
      `,
      )
      .all(taskId)
      .map(attachmentFromRow);
  }

  function listAttachmentsForComment(commentId: string): Attachment[] {
    return db
      .prepare<[string], AttachmentRow>(
        `
        SELECT * FROM attachments WHERE comment_id = ? ORDER BY created_at, id
      `,
      )
      .all(commentId)
      .map(attachmentFromRow);
  }

  function updateAttachment(
    id: string,
    input: UpdateAttachmentInput,
  ): Attachment {
    const current = requireAttachment(id);
    db.prepare<[string, string, number, string, number, string]>(
      `
      UPDATE attachments
      SET file_name = ?, mime = ?, size_bytes = ?, blob_path = ?,
        is_image = ?
      WHERE id = ?
    `,
    ).run(
      input.fileName === undefined
        ? current.fileName
        : requireNonEmpty(input.fileName, "Attachment fileName"),
      input.mime === undefined
        ? current.mime
        : requireNonEmpty(input.mime, "Attachment mime"),
      input.sizeBytes ?? current.sizeBytes,
      input.blobPath === undefined
        ? current.blobPath
        : validateBlobPath(input.blobPath),
      (input.isImage ?? current.isImage) ? 1 : 0,
      id,
    );
    return requireAttachment(id);
  }

  function moveTaskAttachmentsToProject(
    taskId: string,
    projectId: string,
  ): number {
    requireProject(projectId);
    return db
      .prepare<[string, string, string]>(
        `
        UPDATE attachments
        SET project_id = ?, task_id = NULL, comment_id = NULL
        WHERE task_id = ?
          OR comment_id IN (SELECT id FROM comments WHERE task_id = ?)
      `,
      )
      .run(projectId, taskId, taskId).changes;
  }

  function deleteAttachment(id: string): boolean {
    return (
      db.prepare<[string]>("DELETE FROM attachments WHERE id = ?").run(id)
        .changes > 0
    );
  }

  return {
    getAttachment,
    createAttachment,
    listAttachmentsForProject,
    listAttachmentsForTask,
    listAttachmentsForComment,
    updateAttachment,
    moveTaskAttachmentsToProject,
    deleteAttachment,
  };
}
