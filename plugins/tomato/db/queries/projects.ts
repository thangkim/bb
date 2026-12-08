import type {
  CreateProjectInput,
  MoveProjectInput,
  Project,
  UpdateProjectInput,
} from "../types";
import type { PluginDatabase, ProjectRow } from "../row-types";
import { nowIso, createOrValidateUlid } from "../ids";
import { POSITION_STEP, MIN_POSITION_GAP } from "../positions";
import {
  requireNonEmpty,
  validatePrefix,
  validateDueDate,
  validateLinkedBbProjectId,
} from "../validation";
import { projectFromRow } from "../rows";
import type { createFolderStore } from "./folders";

export function createProjectStore(
  db: PluginDatabase,
  folderStore: Pick<ReturnType<typeof createFolderStore>, "requireFolder">,
) {
  const { requireFolder } = folderStore;

  const getProjectRow = db.prepare<[string], ProjectRow>(
    "SELECT * FROM projects WHERE id = ?",
  );

  function getProject(id: string): Project | undefined {
    const row = getProjectRow.get(id);
    return row ? projectFromRow(row) : undefined;
  }

  function requireProject(id: string): Project {
    const project = getProject(id);
    if (!project) throw new Error(`Project not found: ${id}`);
    return project;
  }

  const nextProjectPosition = db.prepare<
    [Project["status"], string],
    { position: number }
  >(
    `
    SELECT COALESCE(MAX(position), 0) + ${POSITION_STEP} AS position
    FROM projects WHERE status = ? AND id <> ?
  `,
  );

  function projectPositionAtEnd(
    status: Project["status"],
    excludedProjectId: string,
  ): number {
    return (
      nextProjectPosition.get(status, excludedProjectId)?.position ??
      POSITION_STEP
    );
  }

  function createProject(input: CreateProjectInput): Project {
    const id = createOrValidateUlid(input.id);
    const folderId = input.folderId ?? null;
    if (folderId !== null) requireFolder(folderId);
    const status = input.status ?? "todo";
    db.prepare<
      [
        string,
        string,
        string,
        string,
        string | null,
        string | null,
        Project["status"],
        Project["priority"],
        string | null,
        string,
        number,
        string,
      ]
    >(
      `
      INSERT INTO projects (
        id, name, prefix, next_task_number, color, folder_id, linked_bb_project_id,
        status, priority, due_date, description, position, created_at
      )
      VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      requireNonEmpty(input.name, "Project name"),
      validatePrefix(input.prefix),
      requireNonEmpty(input.color, "Project color"),
      folderId,
      validateLinkedBbProjectId(input.linkedBbProjectId ?? null),
      status,
      input.priority ?? "none",
      validateDueDate(input.dueDate ?? null),
      input.description ?? "",
      projectPositionAtEnd(status, id),
      nowIso(),
    );
    return requireProject(id);
  }

  function listProjects(folderId?: string | null): Project[] {
    if (folderId === undefined) {
      return db
        .prepare<[], ProjectRow>(
          "SELECT * FROM projects ORDER BY name COLLATE NOCASE, id",
        )
        .all()
        .map(projectFromRow);
    }
    const rows =
      folderId === null
        ? db
            .prepare<[], ProjectRow>(
              "SELECT * FROM projects WHERE folder_id IS NULL ORDER BY name COLLATE NOCASE, id",
            )
            .all()
        : db
            .prepare<[string], ProjectRow>(
              "SELECT * FROM projects WHERE folder_id = ? ORDER BY name COLLATE NOCASE, id",
            )
            .all(folderId);
    return rows.map(projectFromRow);
  }

  function updateProject(id: string, input: UpdateProjectInput): Project {
    const current = requireProject(id);
    const folderId =
      input.folderId === undefined ? current.folderId : input.folderId;
    if (folderId !== null) requireFolder(folderId);
    const status = input.status ?? current.status;
    const position =
      status === current.status
        ? current.position
        : projectPositionAtEnd(status, id);
    db.prepare<
      [
        string,
        string,
        string,
        string | null,
        string | null,
        Project["status"],
        Project["priority"],
        string | null,
        string,
        number,
        string,
      ]
    >(
      `
      UPDATE projects
      SET name = ?, prefix = ?, color = ?, folder_id = ?, linked_bb_project_id = ?,
        status = ?, priority = ?, due_date = ?, description = ?, position = ?
      WHERE id = ?
    `,
    ).run(
      input.name === undefined
        ? current.name
        : requireNonEmpty(input.name, "Project name"),
      input.prefix === undefined
        ? current.prefix
        : validatePrefix(input.prefix),
      input.color === undefined
        ? current.color
        : requireNonEmpty(input.color, "Project color"),
      folderId,
      input.linkedBbProjectId === undefined
        ? current.linkedBbProjectId
        : validateLinkedBbProjectId(input.linkedBbProjectId),
      status,
      input.priority ?? current.priority,
      input.dueDate === undefined
        ? current.dueDate
        : validateDueDate(input.dueDate),
      input.description ?? current.description,
      position,
      id,
    );
    return requireProject(id);
  }

  function renormalizeProjectColumn(
    status: Project["status"],
    excludedProjectId: string,
  ): void {
    const rows = db
      .prepare<[Project["status"], string], { id: string }>(
        `
        SELECT id FROM projects
        WHERE status = ? AND id <> ?
        ORDER BY position, id
      `,
      )
      .all(status, excludedProjectId);
    const update = db.prepare<[number, string]>(
      "UPDATE projects SET position = ? WHERE id = ?",
    );
    rows.forEach((row, index) =>
      update.run((index + 1) * POSITION_STEP, row.id),
    );
  }

  const moveProjectTransaction = db.transaction(
    (id: string, input: MoveProjectInput): Project => {
      requireProject(id);
      if (input.beforeProjectId === id || input.afterProjectId === id) {
        throw new Error("A project cannot be its own reorder neighbor");
      }

      const readNeighbor = (neighborId: string | null): Project | undefined => {
        if (neighborId === null) return undefined;
        const neighbor = requireProject(neighborId);
        if (neighbor.status !== input.status) {
          throw new Error(
            "Reorder neighbors must be in the destination status",
          );
        }
        return neighbor;
      };

      let before = readNeighbor(input.beforeProjectId);
      let after = readNeighbor(input.afterProjectId);
      if (before && after && before.position >= after.position) {
        throw new Error(
          "The before neighbor must sort before the after neighbor",
        );
      }

      const gapIsExhausted =
        before && after
          ? after.position - before.position <= MIN_POSITION_GAP
          : !before && after
            ? after.position <= MIN_POSITION_GAP
            : false;
      if (gapIsExhausted) {
        renormalizeProjectColumn(input.status, id);
        before = readNeighbor(input.beforeProjectId);
        after = readNeighbor(input.afterProjectId);
      }

      let position: number;
      if (before && after) position = (before.position + after.position) / 2;
      else if (before) position = before.position + POSITION_STEP;
      else if (after) position = after.position / 2;
      else position = projectPositionAtEnd(input.status, id);

      db.prepare<[Project["status"], number, string]>(
        "UPDATE projects SET status = ?, position = ? WHERE id = ?",
      ).run(input.status, position, id);
      return requireProject(id);
    },
  );

  function moveProject(id: string, input: MoveProjectInput): Project {
    return moveProjectTransaction(id, input);
  }

  function deleteProject(id: string): boolean {
    return (
      db.prepare<[string]>("DELETE FROM projects WHERE id = ?").run(id)
        .changes > 0
    );
  }

  return {
    getProject,
    requireProject,
    createProject,
    listProjects,
    updateProject,
    moveProject,
    deleteProject,
  };
}
