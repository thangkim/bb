import type {
  CreateLabelInput,
  Label,
  TaskLabel,
  UpdateLabelInput,
} from "../types";
import type { LabelRow, PluginDatabase, TaskLabelRow } from "../row-types";
import { createOrValidateUlid } from "../ids";
import { requireNonEmpty } from "../validation";
import { labelFromRow, taskLabelFromRow } from "../rows";
import type { createProjectStore } from "./projects";
import type { createTaskStore } from "./tasks";

export function createLabelStore(
  db: PluginDatabase,
  projectStore: Pick<ReturnType<typeof createProjectStore>, "requireProject">,
  taskStore: Pick<ReturnType<typeof createTaskStore>, "requireTask">,
) {
  const { requireProject } = projectStore;
  const { requireTask } = taskStore;

  const getLabelRow = db.prepare<[string], LabelRow>(
    "SELECT * FROM labels WHERE id = ?",
  );

  function getLabel(id: string): Label | undefined {
    const row = getLabelRow.get(id);
    return row ? labelFromRow(row) : undefined;
  }

  function requireLabel(id: string): Label {
    const label = getLabel(id);
    if (!label) throw new Error(`Label not found: ${id}`);
    return label;
  }

  function createLabel(input: CreateLabelInput): Label {
    const id = createOrValidateUlid(input.id);
    requireProject(input.projectId);
    db.prepare<[string, string, string, string]>(
      `
      INSERT INTO labels (id, project_id, name, color) VALUES (?, ?, ?, ?)
    `,
    ).run(
      id,
      input.projectId,
      requireNonEmpty(input.name, "Label name"),
      requireNonEmpty(input.color, "Label color"),
    );
    return requireLabel(id);
  }

  function listLabels(projectId: string): Label[] {
    return db
      .prepare<[string], LabelRow>(
        "SELECT * FROM labels WHERE project_id = ? ORDER BY name COLLATE NOCASE, id",
      )
      .all(projectId)
      .map(labelFromRow);
  }

  function updateLabel(id: string, input: UpdateLabelInput): Label {
    const current = requireLabel(id);
    db.prepare<[string, string, string]>(
      "UPDATE labels SET name = ?, color = ? WHERE id = ?",
    ).run(
      input.name === undefined
        ? current.name
        : requireNonEmpty(input.name, "Label name"),
      input.color === undefined
        ? current.color
        : requireNonEmpty(input.color, "Label color"),
      id,
    );
    return requireLabel(id);
  }

  function deleteLabel(id: string): boolean {
    return (
      db.prepare<[string]>("DELETE FROM labels WHERE id = ?").run(id).changes >
      0
    );
  }

  function addTaskLabel(taskId: string, labelId: string): TaskLabel {
    const task = requireTask(taskId);
    const label = requireLabel(labelId);
    if (task.projectId !== label.projectId) {
      throw new Error("A task can only use labels from its own project");
    }
    db.prepare<[string, string]>(
      `
      INSERT INTO task_labels (task_id, label_id) VALUES (?, ?)
      ON CONFLICT (task_id, label_id) DO NOTHING
    `,
    ).run(taskId, labelId);
    return { taskId, labelId };
  }

  function removeTaskLabel(taskId: string, labelId: string): boolean {
    return (
      db
        .prepare<[string, string]>(
          "DELETE FROM task_labels WHERE task_id = ? AND label_id = ?",
        )
        .run(taskId, labelId).changes > 0
    );
  }

  function listTaskLabels(taskId: string): TaskLabel[] {
    return db
      .prepare<[string], TaskLabelRow>(
        "SELECT task_id, label_id FROM task_labels WHERE task_id = ? ORDER BY label_id",
      )
      .all(taskId)
      .map(taskLabelFromRow);
  }

  function listLabelsForTask(taskId: string): Label[] {
    return db
      .prepare<[string], LabelRow>(
        `
        SELECT l.* FROM labels l
        JOIN task_labels tl ON tl.label_id = l.id
        WHERE tl.task_id = ?
        ORDER BY l.name COLLATE NOCASE, l.id
      `,
      )
      .all(taskId)
      .map(labelFromRow);
  }

  return {
    getLabel,
    createLabel,
    listLabels,
    updateLabel,
    deleteLabel,
    addTaskLabel,
    removeTaskLabel,
    listTaskLabels,
    listLabelsForTask,
  };
}
