import type {
  Task,
  TaskRowMeta,
  TaskThread,
  TaskThreadLiveStatus,
  UpsertTaskThreadInput,
} from "../types";
import type { PluginDatabase, TaskRow, TaskThreadRow } from "../row-types";
import { nowIso, createOrValidateUlid } from "../ids";
import { requireNonEmpty, validateThreadId } from "../validation";
import { taskFromRow, taskThreadFromRow, taskSelect } from "../rows";
import type { createTaskStore } from "./tasks";

export function createTaskThreadStore(
  db: PluginDatabase,
  taskStore: Pick<ReturnType<typeof createTaskStore>, "requireTask">,
) {
  const { requireTask } = taskStore;

  const getTaskThreadRow = db.prepare<[string], TaskThreadRow>(
    "SELECT * FROM task_threads WHERE id = ?",
  );

  function getTaskThread(id: string): TaskThread | undefined {
    const row = getTaskThreadRow.get(id);
    return row ? taskThreadFromRow(row) : undefined;
  }

  function getTaskThreadByThreadId(
    taskId: string,
    threadId: string,
  ): TaskThread | undefined {
    const row = db
      .prepare<[string, string], TaskThreadRow>(
        `
        SELECT * FROM task_threads WHERE task_id = ? AND thread_id = ?
      `,
      )
      .get(taskId, threadId);
    return row ? taskThreadFromRow(row) : undefined;
  }

  function listTaskThreadsByThreadId(threadId: string): TaskThread[] {
    return db
      .prepare<[string], TaskThreadRow>(
        `
        SELECT * FROM task_threads
        WHERE thread_id = ?
        ORDER BY task_id, id
      `,
      )
      .all(threadId)
      .map(taskThreadFromRow);
  }

  function listTasksByThreadId(threadId: string): Task[] {
    return db
      .prepare<[string], TaskRow>(
        `${taskSelect}
        JOIN task_threads tt ON tt.task_id = t.id
        WHERE tt.thread_id = ?
        ORDER BY tt.attached_at DESC, t.id`,
      )
      .all(threadId)
      .map(taskFromRow);
  }

  function listRecentTaskTitles(limit: number): string[] {
    return db
      .prepare<[number], { title: string }>(
        "SELECT title FROM tasks ORDER BY created_at DESC, id DESC LIMIT ?",
      )
      .all(limit)
      .map((row) => row.title);
  }

  function requireTaskThread(id: string): TaskThread {
    const thread = getTaskThread(id);
    if (!thread) throw new Error(`Task thread not found: ${id}`);
    return thread;
  }

  function upsertTaskThread(input: UpsertTaskThreadInput): TaskThread {
    requireTask(input.taskId);
    const id = createOrValidateUlid(input.id);
    const timestamp = nowIso();
    db.prepare<
      [
        string,
        string,
        string,
        string,
        string,
        TaskThreadLiveStatus,
        string,
        string,
      ]
    >(
      `
      INSERT INTO task_threads (
        id, task_id, thread_id, preset_name, title, live_status, attached_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (task_id, thread_id) DO UPDATE SET
        preset_name = excluded.preset_name,
        title = excluded.title,
        live_status = excluded.live_status,
        updated_at = excluded.updated_at
    `,
    ).run(
      id,
      input.taskId,
      validateThreadId(input.threadId),
      requireNonEmpty(input.presetName, "Task thread presetName"),
      requireNonEmpty(input.title, "Task thread title"),
      input.liveStatus,
      timestamp,
      timestamp,
    );
    const thread = getTaskThreadByThreadId(input.taskId, input.threadId);
    if (!thread) throw new Error("Task thread upsert failed");
    return thread;
  }

  function listTaskThreads(taskId: string): TaskThread[] {
    return db
      .prepare<[string], TaskThreadRow>(
        `
        SELECT * FROM task_threads
        WHERE task_id = ?
        ORDER BY
          CASE WHEN live_status IN ('completed', 'failed') THEN 1 ELSE 0 END,
          attached_at DESC,
          id DESC
      `,
      )
      .all(taskId)
      .map(taskThreadFromRow);
  }

  function listUnfinishedTaskThreads(): TaskThread[] {
    return db
      .prepare<[], TaskThreadRow>(
        `
        SELECT * FROM task_threads
        WHERE live_status <> 'completed'
        ORDER BY task_id, id
      `,
      )
      .all()
      .map(taskThreadFromRow);
  }

  function taskRowMeta(taskIds: readonly string[]): Map<string, TaskRowMeta> {
    const byTask = new Map<string, TaskRowMeta>();
    for (const taskId of taskIds) {
      byTask.set(taskId, { threads: [] });
    }

    for (let offset = 0; offset < taskIds.length; offset += 500) {
      const ids = taskIds.slice(offset, offset + 500);
      if (ids.length === 0) continue;
      const placeholders = ids.map(() => "?").join(", ");

      const threadRows = db
        .prepare<string[], TaskThreadRow>(
          `
          SELECT * FROM task_threads
          WHERE task_id IN (${placeholders})
          ORDER BY
            task_id,
            CASE WHEN live_status IN ('completed', 'failed') THEN 1 ELSE 0 END,
            attached_at DESC,
            id DESC
        `,
        )
        .all(...ids);
      for (const row of threadRows) {
        byTask.get(row.task_id)?.threads.push(taskThreadFromRow(row));
      }
    }

    return byTask;
  }

  function updateTaskThreadStatus(
    id: string,
    liveStatus: TaskThreadLiveStatus,
  ): TaskThread {
    const current = requireTaskThread(id);
    db.prepare<[string, string, TaskThreadLiveStatus, string, string]>(
      `
      UPDATE task_threads
      SET preset_name = ?, title = ?, live_status = ?, updated_at = ?
      WHERE id = ?
    `,
    ).run(current.presetName, current.title, liveStatus, nowIso(), id);
    return requireTaskThread(id);
  }

  function deleteTaskThread(id: string): boolean {
    return (
      db.prepare<[string]>("DELETE FROM task_threads WHERE id = ?").run(id)
        .changes > 0
    );
  }

  return {
    getTaskThread,
    getTaskThreadByThreadId,
    listTaskThreadsByThreadId,
    listTasksByThreadId,
    listRecentTaskTitles,
    upsertTaskThread,
    listTaskThreads,
    listUnfinishedTaskThreads,
    taskRowMeta,
    updateTaskThreadStatus,
    deleteTaskThread,
  };
}
