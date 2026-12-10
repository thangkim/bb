import {
  definePluginApp,
  experimental_THREAD_ACTION_GROUPS,
} from "@get-bb/plugin-sdk/app";
import { TasksAppShell } from "./shell/app-shell.js";
import { TasksSidebarAccessory } from "./shell/sidebar-accessory.js";
import { TasksSidebarList } from "./shell/sidebar-list.js";
import { TasksNavigationPanel } from "./shell/navigation-panel.js";
import { ATTACHMENT_PREVIEW_TAB } from "./shared/preview-tab.js";
import { AttachmentPreviewTab } from "./views/detail/attachments.js";
import { TaskDirectiveCard, TaskEmbedPanel } from "./views/embed/index.js";
import { ThreadLinksOverlay } from "./thread-links/dialog.js";
import { openThreadLinks } from "./thread-links/store.js";
import { openProposeTask, ProposeTaskOverlay } from "./propose/overlay.js";
import { openQuickAdd, QuickAddOverlay } from "./quick-add/overlay.js";
import { SplitAttachController } from "./split-attach/controller.js";
import {
  isUntrackedSplitAvailable,
  openUntrackedThreadOnRight,
  UntrackedSplitController,
} from "./untracked-split/controller.js";
import { ThreadLinkedWork } from "./thread-header/linked-work.js";
import { TitleDragController } from "./title-drag/controller.js";
import { MentionOpenController } from "./mention-open/controller.js";
import { ComposeAnchor } from "./views/tasks/composer-beside.js";
import { migrateLegacyStorageKeys } from "./shell/legacy-storage.js";

export default definePluginApp((app) => {
  migrateLegacyStorageKeys();
  app.slots.navPanel({
    id: "tasks",
    title: "Tomato",
    icon: "ListTodo",
    path: "tasks",
    component: TasksAppShell,
    experimental_sidebarAccessory: TasksSidebarAccessory,
    fixedTabs: [
      {
        panelId: "tasks",
        id: "navigation",
        title: "Navigation",
        icon: "ListView",
        component: TasksNavigationPanel,
        layout: "flush",
      },
      {
        ...ATTACHMENT_PREVIEW_TAB,
        title: "Preview",
        icon: "File",
        component: AttachmentPreviewTab,
        layout: "flush",
      },
    ],
  });
  app.slots.experimental_threadList({
    id: "tomato-list",
    title: "Tomato",
    description: "The Tomato task list instead of the thread list.",
    component: TasksSidebarList,
  });
  app.slots.threadPanelAction({
    id: "task",
    title: "Task",
    icon: "ListTodo",
    component: TaskEmbedPanel,
  });
  app.slots.experimental_threadHeaderAction({
    id: "linked-work",
    title: "Tomato work",
    component: ThreadLinkedWork,
  });
  app.slots.messageDirective({
    id: "tomato-task",
    component: TaskDirectiveCard,
  });
  app.slots.messageDirective({ id: "my-task", component: TaskDirectiveCard });
  app.slots.experimental_appOverlay({
    id: "thread-links",
    component: ThreadLinksOverlay,
  });
  app.slots.experimental_appOverlay({
    id: "split-attach",
    component: SplitAttachController,
  });
  app.slots.experimental_appOverlay({
    id: "title-drag",
    component: TitleDragController,
  });
  app.slots.experimental_appOverlay({
    id: "mention-open",
    component: MentionOpenController,
  });
  app.slots.experimental_appOverlay({
    id: "untracked-split",
    component: UntrackedSplitController,
  });
  app.commands.register({
    id: "new-untracked-thread-right",
    title: "Tomato: new thread on the right, no task",
    defaultShortcut: { key: "s", alt: true },
    isAvailable: (context) =>
      isUntrackedSplitAvailable() && context.projectId !== null,
    run: openUntrackedThreadOnRight,
  });
  app.slots.experimental_appOverlay({
    id: "compose-anchor",
    component: ComposeAnchor,
  });
  app.slots.experimental_appOverlay({
    id: "propose-task",
    component: ProposeTaskOverlay,
  });
  app.slots.experimental_appOverlay({
    id: "quick-add",
    component: QuickAddOverlay,
  });
  app.commands.register({
    id: "quick-add-task",
    title: "Tomato: quick add task",
    defaultShortcut: { key: "n", mod: true, shift: true },
    run: openQuickAdd,
  });
  app.commands.register({
    id: "attach-thread",
    title: "Tomato: attach this thread to a task",
    defaultShortcut: { key: "m", mod: true, shift: true },
    isAvailable: (context) =>
      context.threadId !== null && context.projectId !== null,
    run: (context) => {
      if (context.threadId === null || context.projectId === null) return;
      openThreadLinks({
        threadId: context.threadId,
        projectId: context.projectId,
      });
    },
  });
  app.slots.experimental_threadAction({
    id: "create-task",
    title: "Create Tomato task…",
    icon: "ListPlus",
    group: experimental_THREAD_ACTION_GROUPS.organize,
    item: ({ thread }) => ({
      label: "Create Tomato task…",
      icon: "ListPlus",
      run: () => {
        openProposeTask(thread.id);
      },
    }),
  });
  app.slots.experimental_threadAction({
    id: "attach",
    title: "Attach to Tomato…",
    icon: "ListTodo",
    group: experimental_THREAD_ACTION_GROUPS.organize,
    item: ({ thread }) => ({
      label: "Attach to Tomato…",
      detail: "⇧⌘M",
      icon: "ListTodo",
      run: () => {
        openThreadLinks({ threadId: thread.id, projectId: thread.projectId });
      },
    }),
  });
});
