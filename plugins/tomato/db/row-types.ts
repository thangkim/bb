import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type {
  Comment,
  PresetEnvironmentKind,
  Project,
  Task,
  TaskThreadLiveStatus,
} from "./types";

export type PluginDatabase = ReturnType<BbPluginApi["storage"]["database"]>;
export type SqlParameter = string | number;

export interface FolderRow {
  id: string;
  name: string;
  parent_folder_id: string | null;
  created_at: string;
}

export interface ProjectRow {
  id: string;
  name: string;
  prefix: string;
  next_task_number: number;
  color: string;
  folder_id: string | null;
  linked_bb_project_id: string | null;
  status: Project["status"];
  priority: Project["priority"];
  due_date: string | null;
  description: string;
  position: number;
  created_at: string;
}

export interface TaskRow {
  id: string;
  project_id: string;
  number: number;
  project_prefix: string;
  title: string;
  description: string;
  status: Task["status"];
  priority: Task["priority"];
  due_date: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface TaskPageRow extends TaskRow {
  cursor_priority: number;
  cursor_due_null: number;
  cursor_due_date: string;
  cursor_project_id: string;
  cursor_status: string;
  cursor_position: number;
  cursor_id: string;
}

export interface TaskListRevisionRow {
  revision: number;
}

export interface LabelRow {
  id: string;
  project_id: string;
  name: string;
  color: string;
}

export interface TaskLabelRow {
  task_id: string;
  label_id: string;
}

export interface CommentRow {
  id: string;
  task_id: string;
  kind: Comment["kind"];
  author_name: string;
  preset_name: string | null;
  thread_id: string | null;
  body: string;
  notified_count: number;
  created_at: string;
}

export interface AttachmentRow {
  id: string;
  project_id: string | null;
  task_id: string | null;
  comment_id: string | null;
  file_name: string;
  mime: string;
  size_bytes: number;
  blob_path: string;
  is_image: number;
  created_at: string;
}

export interface TaskThreadRow {
  id: string;
  task_id: string;
  thread_id: string;
  preset_name: string;
  title: string;
  live_status: TaskThreadLiveStatus;
  attached_at: string;
  updated_at: string;
}

export interface PositionedRow {
  id: string;
  position: number;
}

export interface ProjectThreadRow {
  id: string;
  project_id: string;
  thread_id: string;
  title: string;
  position: number;
  attached_at: string;
}

export interface PresetRow {
  id: string;
  name: string;
  provider_id: string;
  model_id: string;
  reasoning_level: string;
  service_tier: string | null;
  permission_mode: string;
  environment_kind: PresetEnvironmentKind;
  base_branch: string | null;
  machine_id: string | null;
  instructions: string;
  builtin: number;
  created_at: string;
}
