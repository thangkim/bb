import {
  presetPermissionModeSchema,
  presetReasoningLevelSchema,
  presetServiceTierSchema,
} from "../shared/contract.js";
import type {
  Attachment,
  Comment,
  Folder,
  Label,
  Preset,
  Project,
  ProjectThread,
  Task,
  TaskLabel,
  TaskThread,
} from "./types";
import type {
  AttachmentRow,
  CommentRow,
  FolderRow,
  LabelRow,
  PresetRow,
  ProjectRow,
  ProjectThreadRow,
  TaskLabelRow,
  TaskRow,
  TaskThreadRow,
} from "./row-types";

export function folderFromRow(row: FolderRow): Folder {
  return {
    id: row.id,
    name: row.name,
    parentFolderId: row.parent_folder_id,
    createdAt: row.created_at,
  };
}

export function projectFromRow(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    nextTaskNumber: row.next_task_number,
    color: row.color,
    folderId: row.folder_id,
    linkedBbProjectId: row.linked_bb_project_id,
    status: row.status,
    priority: row.priority,
    dueDate: row.due_date,
    description: row.description,
    position: row.position,
    createdAt: row.created_at,
  };
}

export function taskFromRow(row: TaskRow): Task {
  return {
    id: row.id,
    projectId: row.project_id,
    number: row.number,
    key: `${row.project_prefix}-${row.number}`,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueDate: row.due_date,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function labelFromRow(row: LabelRow): Label {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    color: row.color,
  };
}

export function taskLabelFromRow(row: TaskLabelRow): TaskLabel {
  return { taskId: row.task_id, labelId: row.label_id };
}

export function commentFromRow(row: CommentRow): Comment {
  return {
    id: row.id,
    taskId: row.task_id,
    kind: row.kind,
    authorName: row.author_name,
    presetName: row.preset_name,
    threadId: row.thread_id,
    body: row.body,
    notifiedCount: row.notified_count,
    createdAt: row.created_at,
  };
}

export function attachmentFromRow(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    projectId: row.project_id,
    taskId: row.task_id,
    commentId: row.comment_id,
    fileName: row.file_name,
    mime: row.mime,
    sizeBytes: row.size_bytes,
    blobPath: row.blob_path,
    isImage: row.is_image === 1,
    createdAt: row.created_at,
  };
}

export function taskThreadFromRow(row: TaskThreadRow): TaskThread {
  return {
    id: row.id,
    taskId: row.task_id,
    threadId: row.thread_id,
    presetName: row.preset_name,
    title: row.title,
    liveStatus: row.live_status,
    attachedAt: row.attached_at,
    updatedAt: row.updated_at,
  };
}

export function projectThreadFromRow(row: ProjectThreadRow): ProjectThread {
  return {
    id: row.id,
    projectId: row.project_id,
    threadId: row.thread_id,
    title: row.title,
    position: row.position,
    attachedAt: row.attached_at,
  };
}

export function presetFromRow(row: PresetRow): Preset {
  return {
    id: row.id,
    name: row.name,
    providerId: row.provider_id,
    modelId: row.model_id,
    reasoningLevel: presetReasoningLevelSchema.parse(row.reasoning_level),
    serviceTier:
      row.service_tier === null
        ? null
        : presetServiceTierSchema.parse(row.service_tier),
    permissionMode: presetPermissionModeSchema.parse(row.permission_mode),
    environmentKind: row.environment_kind,
    baseBranch: row.base_branch,
    machineId: row.machine_id,
    instructions: row.instructions,
    builtin: row.builtin === 1,
    createdAt: row.created_at,
  };
}

export const taskSelect = `
    SELECT t.*, p.prefix AS project_prefix
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
  `;
