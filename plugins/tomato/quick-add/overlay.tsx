import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type { Priority, Project } from "../shared/contract.js";
import { errorMessage } from "../shared/errors.js";
import { useProjects, useTasksQuery, useTasksRpc } from "../shell/data.js";
import { TasksRefreshProvider } from "../shell/refresh.js";
import { Icon } from "@/components/ui/icon";
import { parseQuickTask } from "./parse.js";
import { ConfirmDialog } from "../components/confirm-dialog.js";
import { DueDateChip, PriorityEditor } from "../views/list/property-menus.js";
import {
  priorityTagLabel,
  priorityTextClassName,
} from "../views/list/icons.js";
import { formatDueDate, PRIORITY_LABELS } from "../views/list/lib.js";
import { LabelsMenu } from "../views/detail/rail.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface QuickAddState {
  request: number;
  bbProjectId: string | null;
}

let state: QuickAddState | null = null;
let requestCount = 0;
const listeners = new Set<() => void>();

function publish(next: QuickAddState | null): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openQuickAdd(context?: { projectId: string | null }): void {
  requestCount += 1;
  publish({ request: requestCount, bbProjectId: context?.projectId ?? null });
}

export function closeQuickAdd(): void {
  publish(null);
}

export function QuickAddOverlay() {
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => null,
  );
  if (current === null) return null;
  return (
    <TasksRefreshProvider>
      <QuickAddBar state={current} />
    </TasksRefreshProvider>
  );
}

const CLOSED_STATUSES: ReadonlySet<Project["status"]> = new Set([
  "done",
  "canceled",
]);

export function pickDefaultProject(
  projects: readonly Project[],
  bbProjectId: string | null,
): Project | null {
  const linked =
    bbProjectId === null
      ? undefined
      : projects.find(
          (project) =>
            project.linkedBbProjectId === bbProjectId &&
            !CLOSED_STATUSES.has(project.status),
        );
  if (linked !== undefined) return linked;
  return (
    projects.find((project) => !CLOSED_STATUSES.has(project.status)) ??
    projects[0] ??
    null
  );
}

interface QuickAddPicks {
  projectId?: string;
  priority?: Priority;
  dueDate?: string | null;
  labelIds?: string[];
}

const PROPERTY_BUTTON =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 text-sm text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[state=open]:bg-state-hover data-[state=open]:text-foreground";

function QuickAddBar({ state: current }: { state: QuickAddState }) {
  const rpc = useTasksRpc();
  const projects = useProjects();
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [picks, setPicks] = useState<QuickAddPicks>({});
  const [priorityOpen, setPriorityOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [current.request]);

  const projectList = useMemo(() => projects.data ?? [], [projects.data]);
  const defaultProject = pickDefaultProject(projectList, current.bbProjectId);
  const today = useMemo(() => new Date(), []);

  const firstPass = parseQuickTask(input, {
    projects: projectList,
    labels: [],
    today,
  });
  const labelProjectId =
    picks.projectId ?? firstPass.projectId ?? defaultProject?.id ?? null;

  const labels = useTasksQuery(
    async (client) =>
      labelProjectId
        ? (await client.call("listLabels", { projectId: labelProjectId }))
            .labels
        : [],
    ["projects:changed"],
    [labelProjectId],
  );
  const labelList = useMemo(() => labels.data ?? [], [labels.data]);

  const result = parseQuickTask(input, {
    projects: projectList,
    labels: labelList,
    today,
  });
  const projectId =
    picks.projectId ?? result.projectId ?? defaultProject?.id ?? null;
  const project = projectList.find((entry) => entry.id === projectId) ?? null;
  const priority: Priority = picks.priority ?? result.priority ?? "none";
  const dueDate = picks.dueDate !== undefined ? picks.dueDate : result.dueDate;
  const labelIds = picks.labelIds ?? result.labelIds;
  const selectedLabels = labelList.filter((label) =>
    labelIds.includes(label.id),
  );

  const typed = input.trim().length > 0;
  const dirty = typed || Object.keys(picks).length > 0;
  const noProjects = projects.data !== undefined && projectList.length === 0;
  const canSubmit =
    !submitting && projectId !== null && result.title.trim().length > 0;

  const requestClose = () => {
    if (submitting) return;
    if (dirty) setConfirmDiscard(true);
    else closeQuickAdd();
  };

  const submit = async (keepOpen: boolean) => {
    if (!canSubmit || projectId === null) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await rpc.call("createTask", {
        projectId,
        title: result.title,
        ...(priority === "none" ? {} : { priority }),
        ...(dueDate === null ? {} : { dueDate }),
        ...(result.status === null ? {} : { status: result.status }),
        ...(labelIds.length === 0 ? {} : { labelIds }),
      });
      if (!response.ok) {
        setError(response.error.message);
        setSubmitting(false);
        return;
      }
      setSubmitting(false);
      if (keepOpen) {
        setInput("");
        setPicks({});
        requestAnimationFrame(() => inputRef.current?.focus());
      } else {
        closeQuickAdd();
      }
    } catch (caught) {
      setError(errorMessage(caught));
      setSubmitting(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      requestClose();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      void submit(event.metaKey || event.ctrlKey || event.shiftKey);
    }
  };

  const actions = (
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <button
        type="button"
        aria-label="Close"
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground"
        onClick={requestClose}
      >
        <Icon name="X" className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Add task"
        disabled={!canSubmit}
        className="flex size-9 items-center justify-center rounded-lg bg-destructive text-destructive-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        onClick={() => void submit(false)}
      >
        <Icon name="ArrowUp" className="size-4" />
      </button>
    </div>
  );

  return createPortal(
    <div
      data-bb-plugin="tomato"
      className="fixed inset-0 z-50"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Quick add task"
        className="absolute top-1/2 left-1/2 w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
      >
        <div className="flex items-center gap-3 p-3 pl-4">
          <input
            ref={inputRef}
            autoFocus
            value={input}
            disabled={submitting}
            placeholder="Task name"
            aria-label="Task name"
            className="h-9 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground disabled:opacity-60"
            onChange={(event) => {
              setInput(event.target.value);
              setError(null);
            }}
            onKeyDown={onKeyDown}
          />
          {typed ? null : actions}
        </div>
        {typed ? (
          <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
            <DueDateChip
              dueDate={dueDate}
              onChange={(next) =>
                setPicks((value) => ({ ...value, dueDate: next }))
              }
              className={cn(
                PROPERTY_BUTTON,
                dueDate !== null && "text-foreground",
              )}
            >
              <Icon name="Clock" className="size-3.5 shrink-0" />
              {dueDate === null ? "Date" : formatDueDate(dueDate)}
            </DueDateChip>
            <PriorityEditor
              priority={priority}
              open={priorityOpen}
              onOpenChange={setPriorityOpen}
              onChange={(next) =>
                setPicks((value) => ({ ...value, priority: next }))
              }
              className={cn(
                PROPERTY_BUTTON,
                priority !== "none" && priorityTextClassName(priority),
              )}
            >
              <Icon name="Flag" className="size-3.5 shrink-0" />
              {priority === "none"
                ? "Priority"
                : (priorityTagLabel(priority) ?? PRIORITY_LABELS[priority])}
            </PriorityEditor>
            {projectId === null ? null : (
              <LabelsMenu
                projectId={projectId}
                labelIds={labelIds}
                labels={labels.data}
                onChange={(next) =>
                  setPicks((value) => ({ ...value, labelIds: next }))
                }
              >
                <button
                  type="button"
                  className={cn(
                    PROPERTY_BUTTON,
                    selectedLabels.length > 0 && "text-foreground",
                  )}
                >
                  <Icon name="Tag" className="size-3.5 shrink-0" />
                  {selectedLabels.length === 0
                    ? "Labels"
                    : selectedLabels.length === 1
                      ? selectedLabels[0]!.name
                      : `${selectedLabels.length} labels`}
                </button>
              </LabelsMenu>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Project"
                  className={cn(PROPERTY_BUTTON, "max-w-48 text-foreground")}
                >
                  {project ? (
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: project.color }}
                    />
                  ) : (
                    <Icon name="Folder" className="size-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {project ? project.name : "Project"}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-48">
                {projectList.map((entry) => (
                  <DropdownMenuItem
                    key={entry.id}
                    onSelect={() =>
                      setPicks((value) => ({
                        ...value,
                        projectId: entry.id,
                        labelIds: [],
                      }))
                    }
                  >
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: entry.color }}
                    />
                    <span className="truncate">{entry.name}</span>
                    {entry.id === projectId ? (
                      <Icon name="Check" className="ml-auto size-3.5" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {actions}
          </div>
        ) : null}
        {noProjects ? (
          <p className="px-4 pb-3 text-xs text-muted-foreground">
            Create a Tomato project first
          </p>
        ) : null}
        {error !== null ? (
          <p role="alert" className="px-4 pb-3 text-xs text-destructive-text">
            {error}
          </p>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={(open) => {
          setConfirmDiscard(open);
          if (!open) requestAnimationFrame(() => inputRef.current?.focus());
        }}
        title="Discard unsaved changes?"
        description="Your unsaved changes will be discarded."
        confirmLabel="Discard"
        onConfirm={closeQuickAdd}
      />
    </div>,
    document.body,
  );
}
