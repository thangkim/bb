import { useEffect, useId, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import SmilePlusIcon from "@hugeicons/core-free-icons/SmilePlusIcon";
import type { Task } from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import type { DelegationRpcContract } from "../../delegate/contract.js";
import { useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import {
  useMentionItems,
  useTasksQuery,
  useTasksRpc,
} from "../../shell/data.js";
import { TasksEditor } from "../../editor/tasks-editor.js";
import { TaskActivity } from "../activity/task-activity.js";
import { useDescriptionFiles } from "./description-files.js";
import { DetailFileActions, DetailLayout } from "./layout.js";
import {
  createDescriptionSaver,
  type DescriptionSaver,
} from "./description-save.js";
import {
  InlineProperties,
  PropertiesRail,
  type TaskPropertyUpdate,
} from "./rail.js";
import { SectionJumpBar, sectionAnchorId } from "./section-jump.js";
import { ThreadsSection } from "./threads.js";
import {
  AttachThreadPicker,
  NewThreadButton,
} from "../tasks/thread-actions.js";
import { useDetailToasts } from "./toast.js";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import { Icon } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useLatestRef } from "../../components/use-latest-ref.js";

interface DetailViewProps {
  taskKey: string;
}

const DESCRIPTION_SAVE_DELAY_MS = 800;
const ACTIVE_PULL_REQUEST_REFRESH_MS = 60_000;

export function EditableTitle({
  id,
  title,
  label,
  onSave,
}: {
  id: string;
  title: string;
  label: string;
  onSave: (title: string) => void;
}) {
  return (
    <h1
      key={`${id}:${title}`}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label={label}
      className="mb-2.5 mt-1 text-2xl font-semibold leading-tight outline-none"
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const next = event.currentTarget.textContent?.trim() ?? "";
        if (!next) {
          event.currentTarget.textContent = title;
          return;
        }
        if (next !== title) onSave(next);
      }}
    >
      {title}
    </h1>
  );
}

function DetailSkeleton() {
  return (
    <DelayedLoading>
      <div className="mx-auto w-full max-w-3xl px-8 py-12">
        <Skeleton className="mb-4 h-7 w-2/3" />
        <Skeleton className="mb-2 h-4 w-full" />
        <Skeleton className="mb-2 h-4 w-5/6" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </DelayedLoading>
  );
}

function TaskDetail({ task }: { task: Task }) {
  const rpc = useTasksRpc();
  const delegationRpc = useRpc<DelegationRpcContract>();
  const { toasts, push, dismiss } = useDetailToasts();

  const [draft, setDraft] = useState<{ taskId: string; markdown: string }>();
  const rpcRef = useLatestRef(rpc);
  const pushRef = useLatestRef(push);
  const saverRef = useRef<DescriptionSaver | null>(null);
  saverRef.current ??= createDescriptionSaver({
    save: async (taskId, markdown) => {
      const result = await rpcRef.current.call("updateTask", {
        taskId,
        description: markdown,
      });
      return result.ok
        ? { ok: true }
        : { ok: false, errorMessage: result.error.message };
    },
    onError: (message) => pushRef.current(message),
    delayMs: DESCRIPTION_SAVE_DELAY_MS,
  });

  const projects = useTasksQuery(
    async (query) => (await query.call("listProjects", {})).projects,
    ["projects:changed"],
  );
  const project = projects.data?.find((entry) => entry.id === task.projectId);

  const labels = useTasksQuery(
    async (query) =>
      (await query.call("listLabels", { projectId: task.projectId })).labels,
    ["projects:changed"],
    [task.projectId],
  );
  const attachments = useTasksQuery(
    async (query) =>
      (await query.call("listAttachments", { taskId: task.id })).attachments,
    ["tasks:changed"],
    [task.id],
    { scope: { taskId: task.id } },
  );
  const threads = useTasksQuery(
    async (query) =>
      (await query.call("listTaskThreads", { taskId: task.id })).taskThreads,
    ["threads:changed"],
    [task.id],
    { scope: { taskId: task.id } },
  );
  const presets = useTasksQuery(
    async (query) => (await query.call("listPresets")).presets,
    ["projects:changed"],
  );
  const pullRequests = useTasksQuery(
    async (query) => query.call("listTaskPullRequests", { taskId: task.id }),
    ["threads:changed"],
    [task.id],
    { scope: { taskId: task.id } },
  );
  const refreshPullRequests = pullRequests.refresh;
  const hasActivePullRequest = (pullRequests.data?.pullRequests ?? []).some(
    (pullRequest) =>
      pullRequest.state === "open" || pullRequest.state === "draft",
  );
  useEffect(() => {
    window.addEventListener("focus", refreshPullRequests);
    return () => window.removeEventListener("focus", refreshPullRequests);
  }, [refreshPullRequests]);
  useEffect(() => {
    if (!hasActivePullRequest) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshPullRequests();
    }, ACTIVE_PULL_REQUEST_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [hasActivePullRequest, refreshPullRequests]);

  const updateTask = async (
    input: TaskPropertyUpdate & { title?: string; description?: string },
  ) => {
    try {
      const result = await rpc.call("updateTask", {
        taskId: task.id,
        ...input,
      });
      if (!result.ok) push(result.error.message);
    } catch (error) {
      push(errorMessage(error));
    }
  };

  const onDescriptionChange = (markdown: string) => {
    setDraft({ taskId: task.id, markdown });
    saverRef.current?.onChange(task.id, markdown);
  };

  useEffect(() => {
    return () => saverRef.current?.flush();
  }, [task.id]);

  const descriptionFiles = useDescriptionFiles({
    owner: { taskId: task.id },
    attachments: attachments.data ?? [],
    onAttachmentsChanged: attachments.refresh,
    onError: push,
  });

  const mentionItems = useMentionItems();
  const navigate = useBbNavigate();

  const descriptionValue =
    draft && draft.taskId === task.id ? draft.markdown : task.description;
  const scope = useId();
  const anchors = {
    description: sectionAnchorId(scope, "description"),
    threads: sectionAnchorId(scope, "threads"),
    activity: sectionAnchorId(scope, "activity"),
  };
  const threadCount = (threads.data ?? []).length;

  return (
    <DetailLayout
      toasts={toasts}
      onDismissToast={dismiss}
      rail={
        <PropertiesRail
          task={task}
          project={project}
          labels={labels.data}
          threads={threads.data ?? []}
          presets={presets.data}
          onUpdate={(update) => void updateTask(update)}
          onError={(message) => push(message)}
          className="hidden @[45rem]:block"
        />
      }
    >
      <SectionJumpBar
        sections={[
          { id: anchors.description, label: "Description" },
          {
            id: anchors.threads,
            label: "Threads",
            count: threadCount > 0 ? String(threadCount) : undefined,
          },
          { id: anchors.activity, label: "Activity" },
        ]}
      />

      <EditableTitle
        id={task.id}
        title={task.title}
        label="Task title"
        onSave={(title) => void updateTask({ title })}
      />

      <InlineProperties
        task={task}
        labels={labels.data}
        onUpdate={(update) => void updateTask(update)}
        className="mb-4 @[45rem]:hidden"
      />

      <div id={anchors.description} className="scroll-mt-10">
        <TasksEditor
          value={descriptionValue}
          onChange={onDescriptionChange}
          variant="doc"
          className="min-h-24"
          placeholder="Add a description… rich text: headings, lists, code, checkboxes, @mentions"
          {...descriptionFiles.editorProps}
          mentionItems={mentionItems}
          onOpenThread={(threadId) => navigate.toThread(threadId)}
        />

        {descriptionFiles.preview}
      </div>

      <DetailFileActions
        leading={
          <button
            type="button"
            title="Reactions coming soon"
            aria-label="Add reaction"
            disabled
            className="flex size-6.5 items-center justify-center rounded-md text-muted-foreground opacity-50"
          >
            <HugeiconsIcon icon={SmilePlusIcon} className="size-4" />
          </button>
        }
        onPickFiles={descriptionFiles.pickFiles}
      />

      <div id={anchors.threads} className="mt-6 scroll-mt-10">
        {(threads.data ?? []).length > 0 ? (
          <ThreadsSection
            threads={threads.data ?? []}
            pullRequests={pullRequests.data?.pullRequests}
            unavailableThreadIds={pullRequests.data?.unavailableThreadIds ?? []}
            onDetach={async (thread) => {
              await delegationRpc.call("taskThreadsDetach", {
                taskId: task.id,
                threadId: thread.threadId,
              });
              threads.refresh();
              pullRequests.refresh();
            }}
            onError={(message) => push(message)}
          />
        ) : null}
        <div className="flex items-center gap-1 pt-1">
          <NewThreadButton
            target={{ kind: "task", taskId: task.id }}
            projectId={task.projectId}
            linked={project?.linkedBbProjectId !== null}
            onError={push}
          />
          <AttachThreadPicker
            target={{ kind: "task", taskId: task.id }}
            attachedThreadIds={(threads.data ?? []).map(
              (thread) => thread.threadId,
            )}
            onError={push}
          />
        </div>
      </div>

      <div id={anchors.activity} className="mt-1 scroll-mt-10">
        <TaskActivity taskId={task.id} />
      </div>
    </DetailLayout>
  );
}

export function DetailView({ taskKey }: DetailViewProps) {
  const query = useTasksQuery(
    async (rpc) => (await rpc.call("getTaskByKey", { taskKey })).task,
    ["tasks:changed"],
    [taskKey],
  );

  if (query.data === undefined) {
    return query.error ? (
      <div className="flex h-full items-center justify-center p-6 text-sm text-destructive">
        {query.error}
      </div>
    ) : (
      <DetailSkeleton />
    );
  }
  if (query.data === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
        <Icon name="FileQuestion" className="size-5" />
        Task {taskKey} was not found.
      </div>
    );
  }
  return <TaskDetail task={query.data} />;
}
