import { useCallback, useMemo, useRef, useState } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";
import { HugeiconsIcon } from "@hugeicons/react";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import type {
  Label,
  Project,
  Task,
  TaskThread,
} from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import { readShowCompletedTasks } from "../../shared/settings.js";
import { sortItems } from "../../shared/sort.js";
import { useTasksRpc } from "../../shell/data.js";
import { useTasksNavigation } from "../../shell/routes.js";
import { useActiveThread } from "../../components/active-thread.js";
import { isActiveThread, THREAD_STATUS_META } from "../detail/meta.js";
import {
  useProjectTasks,
  useTaskListMeta,
  type TaskRowMeta,
} from "../list/data.js";
import { ItemRowCheckbox, ItemRowGrid } from "../list/item-row.js";
import { TaskCheckbox } from "../list/icons.js";
import { partitionLabels } from "../list/lib.js";
import { editedTasks } from "../list/optimistic.js";
import {
  CHIP_TRIGGER_CLASS,
  DueDateChip,
  TaskContextMenu,
  type TaskEditFn,
} from "../list/property-menus.js";
import { useListTaskEdits } from "../list/use-task-edits.js";
import { AttachThreadPicker, NewThreadButton } from "./thread-actions.js";
import { SideChatLinks } from "./side-chats.js";
import { ThreadLink } from "./thread-link.js";
import { useMoveTaskToProject, writeDraggedTask } from "./move-task.js";
import { threadDragProps, useThreadDropTarget } from "./move-thread.js";
import { useThreadsByRecentActivity } from "./thread-order.js";
import {
  useUnarchivedThreadIds,
  withoutArchivedThreads,
} from "./project-threads.js";
import {
  DropLine,
  useReorderList,
  type DropPlacement,
  type ReorderItemProps,
} from "./reorder.js";
import { useTaskSort } from "./task-sort.js";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ParsedChips } from "../../quick-add/parsed-chips.js";
import { useQuickParse } from "../../quick-add/use-quick-parse.js";
import { Icon } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function LabelChips({
  task,
  labelsById,
  projectLabels,
  onEdit,
}: {
  task: Task;
  labelsById: ReadonlyMap<string, Label>;
  projectLabels: readonly Label[];
  onEdit: TaskEditFn;
}) {
  const labels = task.labelIds.flatMap((id) => labelsById.get(id) ?? []);
  const { visible, hidden } = partitionLabels(labels, 2);
  const toggleLabel = (labelId: string) => {
    const labelIds = task.labelIds.includes(labelId)
      ? task.labelIds.filter((id) => id !== labelId)
      : [...task.labelIds, labelId];
    onEdit(task, { labelIds });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Edit labels"
          className={cn(CHIP_TRIGGER_CLASS, "min-w-0 max-w-40")}
        >
          <HugeiconsIcon
            icon={Tag01Icon}
            className="size-3 shrink-0 text-muted-foreground"
          />
          {visible.length > 0 ? (
            <span className="truncate">
              {visible.map((label) => label.name).join(", ")}
            </span>
          ) : null}
          {hidden.length > 0 ? (
            <span className="tabular-nums">+{hidden.length}</span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        {projectLabels.length === 0 ? (
          <DropdownMenuItem disabled>
            No labels in this project
          </DropdownMenuItem>
        ) : null}
        {projectLabels.map((label) => (
          <DropdownMenuCheckboxItem
            key={label.id}
            checked={task.labelIds.includes(label.id)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={() => toggleLabel(label.id)}
          >
            <span
              aria-hidden
              className="mr-2 size-2 rounded-full"
              style={{ backgroundColor: label.color }}
            />
            {label.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const NO_THREADS: readonly TaskThread[] = [];

export function ThreadRow({ thread }: { thread: TaskThread }) {
  return (
    <div
      data-task-thread-id={thread.threadId}
      className="flex min-w-0 flex-col gap-0.5"
      {...threadDragProps(thread.threadId, {
        kind: "task",
        taskId: thread.taskId,
      })}
    >
      <ThreadLink
        threadId={thread.threadId}
        title={thread.title}
        statusLabel={THREAD_STATUS_META[thread.liveStatus].label}
        working={isActiveThread(thread)}
      />
      <SideChatLinks threadId={thread.threadId} />
    </div>
  );
}

interface TaskChecklistRowProps {
  task: Task;
  meta: TaskRowMeta | undefined;
  labelsById: ReadonlyMap<string, Label>;
  projectLabels: readonly Label[];
  otherProjects: readonly Project[];
  unlinkedProjectId: string | null;
  pending: boolean;
  dragProps: ReorderItemProps;
  dropPlacement: DropPlacement | null;
  unarchivedThreadIds: ReadonlySet<string> | null;
  onEdit: TaskEditFn;
  onDelete: () => void;
  onDuplicate: () => void;
  onMoveToProject: (projectId: string) => void;
  onError: (message: string) => void;
}

function TaskTitleInput({
  title,
  onCommit,
  onCancel,
}: {
  title: string;
  onCommit: (title: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(title);
  const settled = useRef(false);
  const commit = () => {
    if (settled.current) return;
    settled.current = true;
    onCommit(value.trim());
  };
  return (
    <input
      autoFocus
      value={value}
      aria-label="Task title"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") commit();
        if (event.key === "Escape") {
          settled.current = true;
          onCancel();
        }
      }}
      onBlur={commit}
      className="h-5 min-w-0 flex-1 rounded-sm bg-transparent text-sm outline-none ring-1 ring-ring"
    />
  );
}

function TaskChecklistRow({
  task,
  meta,
  labelsById,
  projectLabels,
  otherProjects,
  unlinkedProjectId,
  pending,
  dragProps,
  dropPlacement,
  unarchivedThreadIds,
  onEdit,
  onDelete,
  onDuplicate,
  onMoveToProject,
  onError,
}: TaskChecklistRowProps) {
  const navigation = useTasksNavigation();
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const toggleThreads = () => setThreadsOpen((open) => !open);
  const done = task.status === "done";
  const visibleThreads = useMemo(
    () =>
      withoutArchivedThreads(meta?.threads ?? NO_THREADS, unarchivedThreadIds),
    [meta?.threads, unarchivedThreadIds],
  );
  const threads = useThreadsByRecentActivity(visibleThreads);
  const working = (meta?.activeThreads.length ?? 0) > 0;
  const hasLabels = task.labelIds.some((id) => labelsById.has(id));
  const threadDrop = useThreadDropTarget(
    { kind: "task", taskId: task.id },
    onError,
  );
  const activeThreadTask = useActiveThread().taskIds.has(task.id);
  return (
    <TaskContextMenu
      task={task}
      onEdit={onEdit}
      onDelete={onDelete}
      onDuplicate={onDuplicate}
      projectLabels={projectLabels}
      otherProjects={otherProjects}
      onMoveToProject={onMoveToProject}
      onRename={() => setRenaming(true)}
    >
      <div
        data-task-key={task.key}
        aria-busy={pending || undefined}
        {...dragProps}
        onDragOver={(event) => {
          threadDrop.props.onDragOver(event);
          dragProps.onDragOver(event);
        }}
        onDragLeave={threadDrop.props.onDragLeave}
        onDrop={(event) => {
          threadDrop.props.onDrop(event);
          dragProps.onDrop(event);
        }}
        data-thread-drop-target={threadDrop.over || undefined}
        data-thread-drop-owner={threadDrop.props["data-thread-drop-owner"]}
        draggable={!renaming}
        onDragStart={(event) => {
          event.stopPropagation();
          dragProps.onDragStart(event);
          writeDraggedTask(event.dataTransfer, {
            taskId: task.id,
            projectId: task.projectId,
          });
        }}
        data-active-thread-task={activeThreadTask || undefined}
        className={cn(
          "group/task relative -mx-1.5 rounded-md px-1.5 py-0",
          activeThreadTask && "bg-surface-selected",
          threadDrop.over &&
            "bg-surface-selected outline-2 -outline-offset-2 outline-dashed outline-input",
          pending && "opacity-70",
        )}
      >
        <ItemRowGrid
          className="pb-1 pt-0.5"
          expanded={threadsOpen}
          expandLabel={task.title}
          onToggleExpand={toggleThreads}
          checkbox={
            <ItemRowCheckbox
              done={done}
              priority={task.priority}
              label={`Mark ${task.title} ${done ? "not done" : "done"}`}
              onToggle={() => onEdit(task, { status: done ? "todo" : "done" })}
            />
          }
          title={
            renaming ? (
              <div className="relative z-10 col-start-2 row-start-1 min-w-0">
                <TaskTitleInput
                  title={task.title}
                  onCommit={(title) => {
                    setRenaming(false);
                    if (title !== "" && title !== task.title)
                      onEdit(task, { title });
                  }}
                  onCancel={() => setRenaming(false)}
                />
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Open ${task.title} details`}
                onClick={() =>
                  navigation.go({ kind: "task", taskKey: task.key })
                }
                className={cn(
                  "relative z-10 col-start-2 row-start-1 min-w-0 max-w-full cursor-pointer justify-self-start truncate rounded-sm p-0 pt-0.5 text-left text-sm hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  done && "text-muted-foreground line-through",
                )}
              >
                {task.title}
              </button>
            )
          }
          trailing={
            <>
              <button
                type="button"
                aria-expanded={threadsOpen}
                aria-label={
                  threadsOpen
                    ? "Hide attached threads"
                    : "Show attached threads"
                }
                onClick={toggleThreads}
                className={cn(
                  "flex h-5 shrink-0 cursor-pointer items-center gap-0.5 rounded px-1 text-xs tabular-nums hover:bg-state-hover",
                  working ? "text-timeline-accent" : "text-subtle-foreground",
                )}
              >
                <Icon name="MessageSquare" className="size-3" />
                {threads.length > 0 ? <span>{threads.length}</span> : null}
                <Icon
                  name={threadsOpen ? "ChevronUp" : "ChevronDown"}
                  className="size-3"
                />
              </button>
            </>
          }
          meta={
            !threadsOpen && !hasLabels && task.dueDate === null ? null : (
              <>
                {threadsOpen || hasLabels ? (
                  <div className="relative z-10 min-w-0">
                    <LabelChips
                      task={task}
                      labelsById={labelsById}
                      projectLabels={projectLabels}
                      onEdit={onEdit}
                    />
                  </div>
                ) : null}
                {threadsOpen || task.dueDate !== null ? (
                  <div className="relative z-10">
                    <DueDateChip
                      dueDate={task.dueDate}
                      onChange={(dueDate) => onEdit(task, { dueDate })}
                      className={cn(
                        "border-0 hover:bg-state-hover",
                        task.dueDate === null
                          ? "size-5 justify-center px-0"
                          : "px-1",
                      )}
                    />
                  </div>
                ) : null}
                {threadsOpen ? (
                  <div className="relative z-10 flex items-center gap-0.5">
                    <NewThreadButton
                      target={{ kind: "task", taskId: task.id }}
                      projectId={task.projectId}
                      linked={unlinkedProjectId === null}
                      onError={onError}
                      compact
                    />
                    <AttachThreadPicker
                      target={{ kind: "task", taskId: task.id }}
                      attachedThreadIds={threads.map(
                        (thread) => thread.threadId,
                      )}
                      onError={onError}
                      compact
                    />
                  </div>
                ) : null}
              </>
            )
          }
        />
        {threadsOpen && threads.length > 0 ? (
          <div className="ml-7 mt-1 flex flex-col gap-0.5">
            {threads.map((thread) => (
              <ThreadRow key={thread.id} thread={thread} />
            ))}
          </div>
        ) : null}
        <DropLine placement={dropPlacement} />
      </div>
    </TaskContextMenu>
  );
}

export function AddTaskRow({
  projectId,
  onError,
}: {
  projectId: string;
  onError: (message: string) => void;
}) {
  const rpc = useTasksRpc();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const parse = useQuickParse(title, projectId);

  const submit = async () => {
    const { result: parsed, effectiveProjectId } = parse;
    if (!parsed.title || busy) return;
    setBusy(true);
    try {
      const result = await rpc.call("createTask", {
        projectId: effectiveProjectId,
        title: parsed.title,
        ...(parsed.priority === null ? {} : { priority: parsed.priority }),
        ...(parsed.dueDate === null ? {} : { dueDate: parsed.dueDate }),
        ...(parsed.status === null ? {} : { status: parsed.status }),
        ...(parsed.labelIds.length === 0 ? {} : { labelIds: parsed.labelIds }),
      });
      if (result.ok) setTitle("");
      else onError(result.error.message);
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (!adding) {
    return (
      <button
        type="button"
        onClick={() => setAdding(true)}
        className="flex h-7 cursor-pointer items-center gap-2 text-xs text-subtle-foreground hover:text-foreground"
      >
        <span className="flex size-5 items-center justify-center">
          <Icon name="Plus" className="size-3.5" />
        </span>
        Add task
      </button>
    );
  }
  return (
    <div className="flex h-7 items-center gap-2">
      <span className="flex size-5 items-center justify-center">
        <TaskCheckbox done={false} className="opacity-60" />
      </span>
      <input
        autoFocus
        value={title}
        disabled={busy}
        aria-label="New task title"
        placeholder="Task title…"
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") void submit();
          if (event.key === "Escape") {
            setAdding(false);
            setTitle("");
          }
        }}
        onBlur={() => {
          if (!title.trim()) setAdding(false);
        }}
      />
      <ParsedChips
        result={parse.result}
        projects={parse.projects}
        labels={parse.labels}
        today={parse.today}
        className="shrink-0 flex-nowrap"
      />
    </div>
  );
}

interface TaskChecklistProps {
  projectId: string;
  projects: readonly Project[] | undefined;
  labels: readonly Label[] | undefined;
  onError: (message: string) => void;
  alwaysShowCompleted?: boolean;
  className?: string;
}

export function TaskChecklist({
  projectId,
  projects,
  labels,
  onError,
  alwaysShowCompleted = false,
  className,
}: TaskChecklistProps) {
  const tasks = useProjectTasks(projectId);
  const [taskSort] = useTaskSort();
  const meta = useTaskListMeta(tasks.data);
  const edits = useListTaskEdits(tasks.data, onError);
  const showCompleted =
    readShowCompletedTasks(useSettings().values) || alwaysShowCompleted;
  const [completedHere, setCompletedHere] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const { edit, reorder } = edits;
  const editTask = useCallback<TaskEditFn>(
    (task, patch) => {
      if (patch.status === "done") {
        setCompletedHere((current) => new Set(current).add(task.id));
      }
      edit(task, patch);
    },
    [edit],
  );
  const displayTasks = useMemo(() => {
    if (tasks.data === undefined) return undefined;
    const edited = sortItems(
      editedTasks(tasks.data, edits.entries),
      taskSort,
    );
    if (showCompleted) {
      return [
        ...edited.filter((task) => task.status !== "done"),
        ...edited.filter((task) => task.status === "done"),
      ];
    }
    return edited.filter(
      (task) => task.status !== "done" || completedHere.has(task.id),
    );
  }, [tasks.data, edits.entries, showCompleted, completedHere, taskSort]);
  const projectLabels = useMemo(
    () => (labels ?? []).filter((label) => label.projectId === projectId),
    [labels, projectId],
  );
  const labelsById = useMemo(
    () => new Map(projectLabels.map((label) => [label.id, label])),
    [projectLabels],
  );
  const otherProjects = useMemo(
    () => (projects ?? []).filter((project) => project.id !== projectId),
    [projects, projectId],
  );
  const unlinkedProjectId =
    projects?.find((project) => project.id === projectId)?.linkedBbProjectId ===
    null
      ? projectId
      : null;
  const moveTask = useMoveTaskToProject(onError);
  const unarchivedThreadIds = useUnarchivedThreadIds();
  const reorderList = useReorderList<Task>({
    kind: "task",
    scopeId: projectId,
    items: displayTasks ?? [],
    onReorder: (task, { before, after }) => {
      if (taskSort === "manual") reorder(task, before, after);
    },
  });

  if (displayTasks === undefined) {
    return (
      <div className={cn("flex flex-col gap-2 py-1", className)}>
        {tasks.error !== null ? (
          <span className="text-xs text-destructive">{tasks.error}</span>
        ) : (
          <>
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </>
        )}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col", className)} {...reorderList.listProps}>
      {displayTasks.map((task, index) => (
        <TaskChecklistRow
          key={task.id}
          task={task}
          meta={meta.data?.get(task.id)}
          labelsById={labelsById}
          projectLabels={projectLabels}
          otherProjects={otherProjects}
          unlinkedProjectId={unlinkedProjectId}
          pending={edits.pending.has(task.id)}
          dragProps={reorderList.itemProps(task)}
          dropPlacement={reorderList.dropPlacement(task.id)}
          unarchivedThreadIds={unarchivedThreadIds}
          onEdit={editTask}
          onDelete={() => edits.remove(task)}
          onDuplicate={() => edits.duplicate(task, displayTasks[index + 1])}
          onMoveToProject={(targetId) => moveTask(task.id, targetId)}
          onError={onError}
        />
      ))}
      <AddTaskRow projectId={projectId} onError={onError} />
    </div>
  );
}
