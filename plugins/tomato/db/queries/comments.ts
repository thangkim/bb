import type { Comment, CreateCommentInput, UpdateCommentInput } from "../types";
import type { CommentRow, PluginDatabase } from "../row-types";
import { nowIso, createOrValidateUlid } from "../ids";
import { requireNonEmpty, validateThreadId } from "../validation";
import { commentFromRow } from "../rows";
import type { createTaskStore } from "./tasks";

export function createCommentStore(
  db: PluginDatabase,
  taskStore: Pick<ReturnType<typeof createTaskStore>, "requireTask">,
) {
  const { requireTask } = taskStore;

  const getCommentRow = db.prepare<[string], CommentRow>(
    "SELECT * FROM comments WHERE id = ?",
  );

  function getComment(id: string): Comment | undefined {
    const row = getCommentRow.get(id);
    return row ? commentFromRow(row) : undefined;
  }

  function requireComment(id: string): Comment {
    const comment = getComment(id);
    if (!comment) throw new Error(`Comment not found: ${id}`);
    return comment;
  }

  function createComment(input: CreateCommentInput): Comment {
    const id = createOrValidateUlid(input.id);
    requireTask(input.taskId);
    db.prepare<
      [
        string,
        string,
        Comment["kind"],
        string,
        string | null,
        string | null,
        string,
        number,
        string,
      ]
    >(
      `
      INSERT INTO comments (
        id, task_id, kind, author_name, preset_name, thread_id, body,
        notified_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      input.taskId,
      input.kind,
      requireNonEmpty(input.authorName, "Comment authorName"),
      input.presetName ?? null,
      validateThreadId(input.threadId ?? null),
      input.body,
      input.notifiedCount ?? 0,
      nowIso(),
    );
    return requireComment(id);
  }

  function listComments(taskId: string): Comment[] {
    return db
      .prepare<[string], CommentRow>(
        `
        SELECT * FROM comments WHERE task_id = ? ORDER BY created_at, rowid
      `,
      )
      .all(taskId)
      .map(commentFromRow);
  }

  function getLatestAgentComment(
    taskId: string,
    excludeCommentId: string | null,
  ): Comment | undefined {
    const row = db
      .prepare<[string, string | null, string | null], CommentRow>(
        `
        SELECT * FROM comments
        WHERE task_id = ?
          AND kind = 'agent'
          AND (? IS NULL OR id <> ?)
        ORDER BY created_at DESC, rowid DESC
        LIMIT 1
      `,
      )
      .get(taskId, excludeCommentId, excludeCommentId);
    return row ? commentFromRow(row) : undefined;
  }

  function updateComment(id: string, input: UpdateCommentInput): Comment {
    const current = requireComment(id);
    db.prepare<[string, number, string]>(
      `
      UPDATE comments SET body = ?, notified_count = ? WHERE id = ?
    `,
    ).run(
      input.body ?? current.body,
      input.notifiedCount ?? current.notifiedCount,
      id,
    );
    return requireComment(id);
  }

  return {
    getComment,
    requireComment,
    createComment,
    listComments,
    getLatestAgentComment,
    updateComment,
  };
}
