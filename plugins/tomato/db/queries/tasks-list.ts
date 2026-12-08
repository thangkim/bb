import {
  TASKS_PAGE_DEFAULT_LIMIT,
  TASKS_PAGE_MAX_LIMIT,
} from "../../shared/pagination.js";
import type { ListTasksFilters, ListTasksPage, Task } from "../types";
import type {
  PluginDatabase,
  SqlParameter,
  TaskListRevisionRow,
  TaskPageRow,
} from "../row-types";
import { escapeLike } from "../validation";
import { taskFromRow } from "../rows";
import {
  TasksPageCursorError,
  taskQueryFingerprint,
  decodeTaskCursor,
  encodeTaskCursor,
} from "../task-cursor";

export function createTaskListStore(db: PluginDatabase) {
  function listTasksPage(filters: ListTasksFilters = {}): ListTasksPage {
    const clauses: string[] = [];
    const parameters: Record<string, SqlParameter> = {};

    if (filters.projectId !== undefined) {
      clauses.push("t.project_id = @projectId");
      parameters.projectId = filters.projectId;
    }
    if (filters.statuses !== undefined) {
      if (filters.statuses.length === 0) {
        clauses.push("0 = 1");
      } else {
        const names = filters.statuses.map((status, index) => {
          const name = `status${index}`;
          parameters[name] = status;
          return `@${name}`;
        });
        clauses.push(`t.status IN (${names.join(", ")})`);
      }
    }
    if (filters.priorities !== undefined) {
      if (filters.priorities.length === 0) {
        clauses.push("0 = 1");
      } else {
        const names = filters.priorities.map((priority, index) => {
          const name = `priority${index}`;
          parameters[name] = priority;
          return `@${name}`;
        });
        clauses.push(`t.priority IN (${names.join(", ")})`);
      }
    }
    if (filters.labelIds !== undefined) {
      if (filters.labelIds.length === 0) {
        clauses.push("0 = 1");
      } else {
        const names = filters.labelIds.map((labelId, index) => {
          const name = `label${index}`;
          parameters[name] = labelId;
          return `@${name}`;
        });
        clauses.push(`EXISTS (
          SELECT 1 FROM task_labels tl
          WHERE tl.task_id = t.id AND tl.label_id IN (${names.join(", ")})
        )`);
      }
    }
    if (filters.activeOnly === true) {
      clauses.push(`EXISTS (
        SELECT 1 FROM task_threads tt
        WHERE tt.task_id = t.id AND tt.live_status IN ('starting', 'working')
      )`);
    }
    const search = filters.search?.trim();
    if (search) {
      clauses.push(
        search
          .split(/\s+/)
          .map((term, index) => {
            const name = `search${index}`;
            parameters[name] = `%${escapeLike(term)}%`;
            return `(
              t.title LIKE @${name} ESCAPE '\\'
              OR t.description LIKE @${name} ESCAPE '\\'
              OR (p.prefix || '-' || t.number) LIKE @${name} ESCAPE '\\'
            )`;
          })
          .join(" AND "),
      );
    }

    const limit = filters.limit ?? TASKS_PAGE_DEFAULT_LIMIT;
    if (!Number.isInteger(limit) || limit < 1 || limit > TASKS_PAGE_MAX_LIMIT) {
      throw new Error(
        `Task page limit must be an integer from 1 to ${TASKS_PAGE_MAX_LIMIT}`,
      );
    }
    const sort = filters.sort ?? "manual";
    const query = taskQueryFingerprint(filters, sort);
    const cursor =
      filters.cursor === undefined ? null : decodeTaskCursor(filters.cursor);
    if (cursor !== null && cursor.sort !== sort) {
      throw new TasksPageCursorError(
        "cursor_query_mismatch",
        "task-list cursor does not match --sort; start again without --cursor",
      );
    }
    if (cursor !== null && cursor.query !== query) {
      throw new TasksPageCursorError(
        "cursor_query_mismatch",
        "task-list cursor does not match the current filters; start again without --cursor",
      );
    }

    const orderBy =
      sort === "manual"
        ? "cursor_project_id, cursor_position, cursor_id"
        : sort === "priority"
          ? "cursor_priority, cursor_due_null, cursor_due_date, cursor_project_id, cursor_status, cursor_position, cursor_id"
          : "cursor_due_null, cursor_due_date, cursor_priority, cursor_project_id, cursor_status, cursor_position, cursor_id";
    const cursorWhere =
      cursor === null
        ? ""
        : sort === "manual"
          ? "WHERE (cursor_project_id, cursor_position, cursor_id) > (@cursorProjectId, @cursorPosition, @cursorId)"
          : sort === "priority"
            ? "WHERE (cursor_priority, cursor_due_null, cursor_due_date, cursor_project_id, cursor_status, cursor_position, cursor_id) > (@cursorPriority, @cursorDueNull, @cursorDueDate, @cursorProjectId, @cursorStatus, @cursorPosition, @cursorId)"
            : "WHERE (cursor_due_null, cursor_due_date, cursor_priority, cursor_project_id, cursor_status, cursor_position, cursor_id) > (@cursorDueNull, @cursorDueDate, @cursorPriority, @cursorProjectId, @cursorStatus, @cursorPosition, @cursorId)";
    if (cursor !== null) {
      parameters.cursorPriority = cursor.key.priority;
      parameters.cursorDueNull = cursor.key.dueNull;
      parameters.cursorDueDate = cursor.key.dueDate;
      parameters.cursorProjectId = cursor.key.projectId;
      parameters.cursorStatus = cursor.key.status;
      parameters.cursorPosition = cursor.key.position;
      parameters.cursorId = cursor.key.id;
    }
    parameters.pageLimit = limit + 1;
    const filteredWhere =
      clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

    const readPage = db.transaction((): ListTasksPage => {
      const revision = db
        .prepare<[], TaskListRevisionRow>(
          "SELECT revision FROM task_list_revision WHERE id = 1",
        )
        .get()?.revision;
      if (revision === undefined) {
        throw new Error("Task-list revision state is unavailable");
      }
      if (cursor !== null && cursor.revision !== revision) {
        throw new TasksPageCursorError(
          "stale_cursor",
          "task-list data changed after this cursor was issued; restart pagination without --cursor",
        );
      }

      const rows = db
        .prepare<Record<string, SqlParameter>, TaskPageRow>(
          `
            WITH filtered_tasks AS (
              SELECT
                t.*,
                p.prefix AS project_prefix,
                CASE t.priority
                  WHEN 'urgent' THEN 0
                  WHEN 'high' THEN 1
                  WHEN 'medium' THEN 2
                  WHEN 'low' THEN 3
                  WHEN 'none' THEN 4
                  ELSE 5
                END AS cursor_priority,
                CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END AS cursor_due_null,
                COALESCE(t.due_date, '') AS cursor_due_date,
                t.project_id AS cursor_project_id,
                t.status AS cursor_status,
                t.position AS cursor_position,
                t.id AS cursor_id
              FROM tasks t
              JOIN projects p ON p.id = t.project_id
              ${filteredWhere}
            )
            SELECT *
            FROM filtered_tasks
            ${cursorWhere}
            ORDER BY ${orderBy}
            LIMIT @pageLimit
          `,
        )
        .all(parameters);
      const hasMore = rows.length > limit;
      const pageRows = rows.slice(0, limit);
      const last = pageRows.at(-1);
      return {
        tasks: pageRows.map(taskFromRow),
        nextCursor:
          hasMore && last !== undefined
            ? encodeTaskCursor({
                version: 1,
                revision,
                query,
                sort,
                key: {
                  priority: last.cursor_priority,
                  dueNull: last.cursor_due_null,
                  dueDate: last.cursor_due_date,
                  projectId: last.cursor_project_id,
                  status: last.cursor_status,
                  position: last.cursor_position,
                  id: last.cursor_id,
                },
              })
            : null,
      };
    });

    return readPage();
  }

  function listTasks(filters: ListTasksFilters = {}): Task[] {
    const unpagedFilters: ListTasksFilters = { ...filters };
    delete unpagedFilters.limit;
    delete unpagedFilters.cursor;
    const tasks: Task[] = [];
    let cursor: string | undefined;
    do {
      const page = listTasksPage({
        ...unpagedFilters,
        limit: TASKS_PAGE_MAX_LIMIT,
        ...(cursor === undefined ? {} : { cursor }),
      });
      tasks.push(...page.tasks);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return tasks;
  }

  return {
    listTasksPage,
    listTasks,
  };
}
