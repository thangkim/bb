import type {
  Project,
  ProjectThread,
  ReorderInput,
  UpsertProjectThreadInput,
} from "../types";
import type {
  PluginDatabase,
  ProjectRow,
  ProjectThreadRow,
} from "../row-types";
import { nowIso, createOrValidateUlid } from "../ids";
import { POSITION_STEP, type createReorderedPosition } from "../positions";
import { requireNonEmpty, validateThreadId } from "../validation";
import { projectFromRow, projectThreadFromRow } from "../rows";
import type { createProjectStore } from "./projects";

export function createProjectThreadStore(
  db: PluginDatabase,
  projectStore: Pick<ReturnType<typeof createProjectStore>, "requireProject">,
  reorderedPosition: ReturnType<typeof createReorderedPosition>,
) {
  const { requireProject } = projectStore;

  function listProjectsByThreadId(threadId: string): Project[] {
    return db
      .prepare<[string], ProjectRow>(
        `
        SELECT p.* FROM projects p
        JOIN project_threads pt ON pt.project_id = p.id
        WHERE pt.thread_id = ?
        ORDER BY pt.attached_at DESC, p.id
      `,
      )
      .all(threadId)
      .map(projectFromRow);
  }

  function getProjectThreadByThreadId(
    projectId: string,
    threadId: string,
  ): ProjectThread | undefined {
    const row = db
      .prepare<[string, string], ProjectThreadRow>(
        `
        SELECT * FROM project_threads WHERE project_id = ? AND thread_id = ?
      `,
      )
      .get(projectId, threadId);
    return row ? projectThreadFromRow(row) : undefined;
  }

  function upsertProjectThread(input: UpsertProjectThreadInput): ProjectThread {
    requireProject(input.projectId);
    const id = createOrValidateUlid(input.id);
    const timestamp = nowIso();
    db.prepare<[string, string, string, string, string, string]>(
      `
      INSERT INTO project_threads (
        id, project_id, thread_id, title, position, attached_at
      ) VALUES (
        ?, ?, ?, ?,
        (
          SELECT COALESCE(MIN(position), ${POSITION_STEP * 2}) - ${POSITION_STEP}
          FROM project_threads WHERE project_id = ?
        ),
        ?
      )
      ON CONFLICT (project_id, thread_id) DO UPDATE SET
        title = excluded.title
    `,
    ).run(
      id,
      input.projectId,
      validateThreadId(input.threadId),
      requireNonEmpty(input.title, "Project thread title"),
      input.projectId,
      timestamp,
    );
    const thread = getProjectThreadByThreadId(input.projectId, input.threadId);
    if (!thread) throw new Error("Project thread upsert failed");
    return thread;
  }

  function listProjectThreads(projectId: string): ProjectThread[] {
    return db
      .prepare<[string], ProjectThreadRow>(
        `
        SELECT * FROM project_threads
        WHERE project_id = ?
        ORDER BY position, id
      `,
      )
      .all(projectId)
      .map(projectThreadFromRow);
  }

  function listProjectThreadsForProjects(
    projectIds: readonly string[],
  ): ProjectThread[] {
    const threads: ProjectThread[] = [];
    for (let offset = 0; offset < projectIds.length; offset += 500) {
      const ids = projectIds.slice(offset, offset + 500);
      if (ids.length === 0) continue;
      const placeholders = ids.map(() => "?").join(", ");
      const rows = db
        .prepare<string[], ProjectThreadRow>(
          `
          SELECT * FROM project_threads
          WHERE project_id IN (${placeholders})
          ORDER BY project_id, position, id
        `,
        )
        .all(...ids);
      threads.push(...rows.map(projectThreadFromRow));
    }
    return threads;
  }

  const reorderProjectThreadTransaction = db.transaction(
    (projectId: string, threadId: string, input: ReorderInput) => {
      const thread = getProjectThreadByThreadId(projectId, threadId);
      if (!thread) {
        throw new Error(
          `Thread ${threadId} is not attached to project ${projectId}`,
        );
      }
      const neighborId = (neighborThreadId: string | null): string | null => {
        if (neighborThreadId === null) return null;
        const neighbor = getProjectThreadByThreadId(
          projectId,
          neighborThreadId,
        );
        if (!neighbor) {
          throw new Error(
            `Thread ${neighborThreadId} is not attached to project ${projectId}`,
          );
        }
        return neighbor.id;
      };
      const position = reorderedPosition(
        "project_threads",
        projectId,
        thread.id,
        {
          beforeId: neighborId(input.beforeId),
          afterId: neighborId(input.afterId),
        },
      );
      db.prepare<[number, string]>(
        "UPDATE project_threads SET position = ? WHERE id = ?",
      ).run(position, thread.id);
      const reordered = getProjectThreadByThreadId(projectId, threadId);
      if (!reordered) throw new Error("Project thread reorder failed");
      return reordered;
    },
  );

  function reorderProjectThread(
    projectId: string,
    threadId: string,
    input: ReorderInput,
  ): ProjectThread {
    return reorderProjectThreadTransaction(projectId, threadId, input);
  }

  function deleteProjectThread(id: string): boolean {
    return (
      db.prepare<[string]>("DELETE FROM project_threads WHERE id = ?").run(id)
        .changes > 0
    );
  }

  return {
    listProjectsByThreadId,
    getProjectThreadByThreadId,
    upsertProjectThread,
    listProjectThreads,
    listProjectThreadsForProjects,
    reorderProjectThread,
    deleteProjectThread,
  };
}
