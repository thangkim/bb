import type { ReorderInput } from "./types";
import type { PluginDatabase, PositionedRow } from "./row-types";

export const POSITION_STEP = 1_024;
export const MIN_POSITION_GAP = 0.000_001;

export function createReorderedPosition(db: PluginDatabase) {
  function reorderedPosition(
    table: "tasks" | "project_threads",
    projectId: string,
    id: string,
    input: ReorderInput,
  ): number {
    if (input.beforeId === id || input.afterId === id) {
      throw new Error("An item cannot be its own reorder neighbor");
    }
    const readAnchor = db.prepare<[string, string], PositionedRow>(
      `SELECT id, position FROM ${table} WHERE id = ? AND project_id = ?`,
    );
    const readNext = db.prepare<
      [string, string, number, number, string],
      PositionedRow
    >(
      `
      SELECT id, position FROM ${table}
      WHERE project_id = ? AND id <> ?
        AND (position > ? OR (position = ? AND id > ?))
      ORDER BY position, id
      LIMIT 1
    `,
    );
    const readPrevious = db.prepare<
      [string, string, number, number, string],
      PositionedRow
    >(
      `
      SELECT id, position FROM ${table}
      WHERE project_id = ? AND id <> ?
        AND (position < ? OR (position = ? AND id < ?))
      ORDER BY position DESC, id DESC
      LIMIT 1
    `,
    );
    const anchor = (anchorId: string | null): PositionedRow | undefined => {
      if (anchorId === null) return undefined;
      const row = readAnchor.get(anchorId, projectId);
      if (!row) {
        throw new Error(`Reorder neighbor is not in this project: ${anchorId}`);
      }
      return row;
    };
    const neighbors = (): [
      PositionedRow | undefined,
      PositionedRow | undefined,
    ] => {
      const before = anchor(input.beforeId);
      const after = anchor(input.afterId);
      if (before && !after) {
        return [
          before,
          readNext.get(
            projectId,
            id,
            before.position,
            before.position,
            before.id,
          ),
        ];
      }
      if (after && !before) {
        return [
          readPrevious.get(
            projectId,
            id,
            after.position,
            after.position,
            after.id,
          ),
          after,
        ];
      }
      return [before, after];
    };

    let [before, after] = neighbors();
    if (before && after) {
      if (
        before.position > after.position ||
        (before.position === after.position && before.id >= after.id)
      ) {
        throw new Error(
          "The before neighbor must sort before the after neighbor",
        );
      }
      if (after.position - before.position <= MIN_POSITION_GAP) {
        const rows = db
          .prepare<[string], { id: string }>(
            `SELECT id FROM ${table} WHERE project_id = ? ORDER BY position, id`,
          )
          .all(projectId);
        const update = db.prepare<[number, string]>(
          `UPDATE ${table} SET position = ? WHERE id = ?`,
        );
        rows.forEach((row, index) =>
          update.run((index + 1) * POSITION_STEP, row.id),
        );
        [before, after] = neighbors();
      }
    }
    if (before && after) return (before.position + after.position) / 2;
    if (before) return before.position + POSITION_STEP;
    if (after) return after.position - POSITION_STEP;
    return (
      db
        .prepare<[string, string], { position: number }>(
          `
          SELECT COALESCE(MAX(position), 0) + ${POSITION_STEP} AS position
          FROM ${table} WHERE project_id = ? AND id <> ?
        `,
        )
        .get(projectId, id)?.position ?? POSITION_STEP
    );
  }

  return reorderedPosition;
}
