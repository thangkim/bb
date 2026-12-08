import type {
  CreateTaskInput,
  ReorderInput,
  Task,
  UpdateTaskInput,
} from "../types";
import type { PluginDatabase, TaskRow } from "../row-types";
import { nowIso, createOrValidateUlid } from "../ids";
import { POSITION_STEP, type createReorderedPosition } from "../positions";
import { requireNonEmpty, validateDueDate } from "../validation";
import { taskFromRow, taskSelect } from "../rows";
import type { createProjectStore } from "./projects";

export function createTaskStore(
  db: PluginDatabase,
  projectStore: Pick<ReturnType<typeof createProjectStore>, "requireProject">,
  reorderedPosition: ReturnType<typeof createReorderedPosition>,
) {
  const { requireProject } = projectStore;

  const getTaskRow = db.prepare<[string], TaskRow>(
    `${taskSelect} WHERE t.id = ?`,
  );

  function getTask(id: string): Task | undefined {
    const row = getTaskRow.get(id);
    return row ? taskFromRow(row) : undefined;
  }

  const getTaskByKeyRow = db.prepare<[string, number], TaskRow>(
    `${taskSelect} WHERE p.prefix = ? COLLATE NOCASE AND t.number = ?`,
  );

  function getTaskByKey(key: string): Task | undefined {
    const match = /^([A-Za-z][A-Za-z0-9]{0,9})-(\d+)$/.exec(key.trim());
    if (!match) return undefined;
    const [, prefix, number] = match;
    if (prefix === undefined || number === undefined) return undefined;
    const row = getTaskByKeyRow.get(prefix, Number(number));
    return row ? taskFromRow(row) : undefined;
  }

  function requireTask(id: string): Task {
    const task = getTask(id);
    if (!task) throw new Error(`Task not found: ${id}`);
    return task;
  }

  const createTaskTransaction = db.transaction(
    (input: CreateTaskInput): Task => {
      const project = requireProject(input.projectId);
      const id = createOrValidateUlid(input.id);
      const status = input.status ?? "todo";
      const position =
        db
          .prepare<[string], { position: number }>(
            `
          SELECT COALESCE(MAX(position), 0) + ${POSITION_STEP} AS position
          FROM tasks WHERE project_id = ?
        `,
          )
          .get(project.id)?.position ?? POSITION_STEP;
      const createdAt = nowIso();

      const allocated = db
        .prepare<[string, number]>(
          `
        UPDATE projects
        SET next_task_number = next_task_number + 1
        WHERE id = ? AND next_task_number = ?
      `,
        )
        .run(project.id, project.nextTaskNumber);
      if (allocated.changes !== 1) {
        throw new Error(
          `Could not allocate the next task number for ${project.id}`,
        );
      }

      db.prepare<
        [
          string,
          string,
          number,
          string,
          string,
          Task["status"],
          Task["priority"],
          string | null,
          number,
          string,
          string,
        ]
      >(
        `
      INSERT INTO tasks (
        id, project_id, number, title, description, status, priority, due_date,
        position, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      ).run(
        id,
        project.id,
        project.nextTaskNumber,
        requireNonEmpty(input.title, "Task title"),
        input.description ?? "",
        status,
        input.priority ?? "none",
        validateDueDate(input.dueDate ?? null),
        position,
        createdAt,
        createdAt,
      );
      return requireTask(id);
    },
  );

  function createTask(input: CreateTaskInput): Task {
    return createTaskTransaction(input);
  }

  const updateTaskTransaction = db.transaction(
    (id: string, input: UpdateTaskInput): Task => {
      const current = requireTask(id);
      db.prepare<
        [
          string,
          string,
          Task["status"],
          Task["priority"],
          string | null,
          string,
          string,
        ]
      >(
        `
        UPDATE tasks SET
          title = ?, description = ?, status = ?, priority = ?, due_date = ?,
          updated_at = ?
        WHERE id = ?
      `,
      ).run(
        input.title === undefined
          ? current.title
          : requireNonEmpty(input.title, "Task title"),
        input.description ?? current.description,
        input.status ?? current.status,
        input.priority ?? current.priority,
        input.dueDate === undefined
          ? current.dueDate
          : validateDueDate(input.dueDate),
        nowIso(),
        id,
      );
      return requireTask(id);
    },
  );

  function updateTask(id: string, input: UpdateTaskInput): Task {
    return updateTaskTransaction(id, input);
  }

  const moveTaskToProjectTransaction = db.transaction(
    (id: string, projectId: string): Task => {
      const task = requireTask(id);
      if (task.projectId === projectId) return task;
      const project = requireProject(projectId);
      const allocated = db
        .prepare<[string, number]>(
          `
        UPDATE projects
        SET next_task_number = next_task_number + 1
        WHERE id = ? AND next_task_number = ?
      `,
        )
        .run(project.id, project.nextTaskNumber);
      if (allocated.changes !== 1) {
        throw new Error(
          `Could not allocate the next task number for ${project.id}`,
        );
      }
      const position =
        db
          .prepare<[string], { position: number }>(
            `
          SELECT COALESCE(MAX(position), 0) + ${POSITION_STEP} AS position
          FROM tasks WHERE project_id = ?
        `,
          )
          .get(project.id)?.position ?? POSITION_STEP;
      db.prepare<[string, string]>(
        `
        DELETE FROM task_labels
        WHERE task_id = ?
          AND label_id IN (SELECT id FROM labels WHERE project_id <> ?)
      `,
      ).run(id, project.id);
      db.prepare<[string, number, number, string, string]>(
        `
        UPDATE tasks
        SET project_id = ?, number = ?, position = ?, updated_at = ?
        WHERE id = ?
      `,
      ).run(project.id, project.nextTaskNumber, position, nowIso(), id);
      return requireTask(id);
    },
  );

  function moveTaskToProject(id: string, projectId: string): Task {
    return moveTaskToProjectTransaction(id, projectId);
  }

  const reorderTaskTransaction = db.transaction(
    (id: string, input: ReorderInput): Task => {
      const task = requireTask(id);
      const position = reorderedPosition("tasks", task.projectId, id, input);
      db.prepare<[number, string]>(
        "UPDATE tasks SET position = ? WHERE id = ?",
      ).run(position, id);
      return requireTask(id);
    },
  );

  function reorderTask(id: string, input: ReorderInput): Task {
    return reorderTaskTransaction(id, input);
  }

  function deleteTask(id: string): boolean {
    return (
      db.prepare<[string]>("DELETE FROM tasks WHERE id = ?").run(id).changes > 0
    );
  }

  return {
    getTask,
    getTaskByKey,
    requireTask,
    createTask,
    updateTask,
    moveTaskToProject,
    reorderTask,
    deleteTask,
  };
}
