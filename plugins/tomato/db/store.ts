import { initializeTasksSchema } from "./schema";
import type { PluginDatabase } from "./row-types";
import { createReorderedPosition } from "./positions";
import { createFolderStore } from "./queries/folders";
import { createProjectStore } from "./queries/projects";
import { createTaskListStore } from "./queries/tasks-list";
import { createTaskStore } from "./queries/tasks";
import { createLabelStore } from "./queries/labels";
import { createCommentStore } from "./queries/comments";
import { createAttachmentStore } from "./queries/attachments";
import { createTaskThreadStore } from "./queries/task-threads";
import { createProjectThreadStore } from "./queries/project-threads";
import { createPresetStore } from "./queries/presets";

export { TasksPageCursorError } from "./task-cursor";
export { escapeLike } from "./validation";

export function createTasksStore(db: PluginDatabase) {
  initializeTasksSchema(db);

  const reorderedPosition = createReorderedPosition(db);
  const folderStore = createFolderStore(db);
  const projectStore = createProjectStore(db, folderStore);
  const taskStore = createTaskStore(db, projectStore, reorderedPosition);
  const taskListStore = createTaskListStore(db);
  const labelStore = createLabelStore(db, projectStore, taskStore);
  const commentStore = createCommentStore(db, taskStore);
  const attachmentStore = createAttachmentStore(
    db,
    projectStore,
    taskStore,
    commentStore,
  );
  const taskThreadStore = createTaskThreadStore(db, taskStore);
  const projectThreadStore = createProjectThreadStore(
    db,
    projectStore,
    reorderedPosition,
  );
  const presetStore = createPresetStore(db);

  return {
    createFolder: folderStore.createFolder,
    getFolder: folderStore.getFolder,
    listFolders: folderStore.listFolders,
    updateFolder: folderStore.updateFolder,
    deleteFolder: folderStore.deleteFolder,
    createProject: projectStore.createProject,
    getProject: projectStore.getProject,
    listProjects: projectStore.listProjects,
    updateProject: projectStore.updateProject,
    moveProject: projectStore.moveProject,
    deleteProject: projectStore.deleteProject,
    createTask: taskStore.createTask,
    getTask: taskStore.getTask,
    getTaskByKey: taskStore.getTaskByKey,
    listTasksPage: taskListStore.listTasksPage,
    listTasks: taskListStore.listTasks,
    updateTask: taskStore.updateTask,
    moveTaskToProject: taskStore.moveTaskToProject,
    reorderTask: taskStore.reorderTask,
    deleteTask: taskStore.deleteTask,
    createLabel: labelStore.createLabel,
    getLabel: labelStore.getLabel,
    listLabels: labelStore.listLabels,
    updateLabel: labelStore.updateLabel,
    deleteLabel: labelStore.deleteLabel,
    addTaskLabel: labelStore.addTaskLabel,
    removeTaskLabel: labelStore.removeTaskLabel,
    listTaskLabels: labelStore.listTaskLabels,
    listLabelsForTask: labelStore.listLabelsForTask,
    createComment: commentStore.createComment,
    getComment: commentStore.getComment,
    listComments: commentStore.listComments,
    getLatestAgentComment: commentStore.getLatestAgentComment,
    updateComment: commentStore.updateComment,
    createAttachment: attachmentStore.createAttachment,
    getAttachment: attachmentStore.getAttachment,
    listAttachmentsForProject: attachmentStore.listAttachmentsForProject,
    listAttachmentsForTask: attachmentStore.listAttachmentsForTask,
    listAttachmentsForComment: attachmentStore.listAttachmentsForComment,
    updateAttachment: attachmentStore.updateAttachment,
    moveTaskAttachmentsToProject:
      attachmentStore.moveTaskAttachmentsToProject,
    deleteAttachment: attachmentStore.deleteAttachment,
    upsertTaskThread: taskThreadStore.upsertTaskThread,
    getTaskThread: taskThreadStore.getTaskThread,
    getTaskThreadByThreadId: taskThreadStore.getTaskThreadByThreadId,
    listTaskThreadsByThreadId: taskThreadStore.listTaskThreadsByThreadId,
    listTasksByThreadId: taskThreadStore.listTasksByThreadId,
    listTaskThreads: taskThreadStore.listTaskThreads,
    listUnfinishedTaskThreads: taskThreadStore.listUnfinishedTaskThreads,
    taskRowMeta: taskThreadStore.taskRowMeta,
    updateTaskThreadStatus: taskThreadStore.updateTaskThreadStatus,
    deleteTaskThread: taskThreadStore.deleteTaskThread,
    upsertProjectThread: projectThreadStore.upsertProjectThread,
    getProjectThreadByThreadId: projectThreadStore.getProjectThreadByThreadId,
    listProjectThreads: projectThreadStore.listProjectThreads,
    listProjectThreadsForProjects:
      projectThreadStore.listProjectThreadsForProjects,
    reorderProjectThread: projectThreadStore.reorderProjectThread,
    listProjectsByThreadId: projectThreadStore.listProjectsByThreadId,
    listRecentTaskTitles: taskThreadStore.listRecentTaskTitles,
    deleteProjectThread: projectThreadStore.deleteProjectThread,
    createPreset: presetStore.createPreset,
    getPreset: presetStore.getPreset,
    listPresets: presetStore.listPresets,
    updatePreset: presetStore.updatePreset,
    deletePreset: presetStore.deletePreset,
  };
}

export type TasksStore = ReturnType<typeof createTasksStore>;
