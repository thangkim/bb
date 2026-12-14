import { useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import type {
  Label,
  Project,
  ProjectStatus,
  Task,
  Priority,
  TaskStatus,
  TaskThread,
} from "../../shared/contract.js";
import { PRIORITIES, PROJECT_STATUSES } from "../../shared/contract.js";
import type { Preset } from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import { useTasksQuery, useTasksRpc } from "../../shell/data.js";
import { isActiveThread } from "./meta.js";
import { priorityTagLabel, StatusIcon, TaskCheckbox } from "../list/icons.js";
import {
  DUE_DATE_PRESETS,
  formatDueDate,
  localIsoDate,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from "../list/lib.js";
import { DispatchControl } from "./threads.js";
import { DEFAULT_COLOR } from "../manage/shared.js";
import type { BbProjectOption } from "../../shared/contract.js";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface TaskPropertyUpdate {
  status?: TaskStatus;
  priority?: Priority;
  dueDate?: string | null;
  labelIds?: string[];
}

interface TaskPropertiesProps {
  task: Task;
  project: Project | undefined;
  labels: Label[] | undefined;
  threads: TaskThread[];
  onUpdate: (update: TaskPropertyUpdate) => void;
}

function LabelChip({
  label,
  onRemove,
}: {
  label: Label;
  onRemove: () => void;
}) {
  return (
    <span className={CHIP_CLASS}>
      {label.name}
      <button
        type="button"
        aria-label={`Remove label ${label.name}`}
        onClick={onRemove}
        className="-mr-1 flex size-4 cursor-pointer items-center justify-center rounded-sm hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Icon name="X" className="size-3" />
      </button>
    </span>
  );
}

export function ProjectStatusMenu({
  status,
  onChange,
  triggerClassName,
}: {
  status: ProjectStatus;
  onChange: (status: ProjectStatus) => void;
  triggerClassName: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Status: ${STATUS_LABELS[status]}`}
          className={triggerClassName}
        >
          <StatusIcon status={status} />
          {STATUS_LABELS[status]}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {PROJECT_STATUSES.map((option) => (
          <DropdownMenuItem key={option} onSelect={() => onChange(option)}>
            <StatusIcon status={option} />
            {STATUS_LABELS[option]}
            {option === status ? (
              <Icon name="Check" className="ml-auto size-3.5" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DoneToggle({
  status,
  onChange,
  triggerClassName,
}: {
  status: TaskStatus;
  onChange: (status: TaskStatus) => void;
  triggerClassName: string;
}) {
  const done = status === "done";
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      onClick={() => onChange(done ? "todo" : "done")}
      className={triggerClassName}
    >
      <TaskCheckbox done={done} />
      {done ? "Done" : "Not done"}
    </button>
  );
}

export function PriorityMenu({
  priority,
  onChange,
  triggerClassName,
}: {
  priority: Priority;
  onChange: (priority: Priority) => void;
  triggerClassName: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Priority: ${PRIORITY_LABELS[priority]}`}
          className={triggerClassName}
        >
          <TaskCheckbox done={false} priority={priority} />
          {priorityTagLabel(priority) ?? PRIORITY_LABELS[priority]}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {PRIORITIES.filter((option) => option !== "none").map((option) => (
          <DropdownMenuItem key={option} onSelect={() => onChange(option)}>
            <TaskCheckbox done={false} priority={option} />
            {priorityTagLabel(option)}
            {option === priority ? (
              <Icon name="Check" className="ml-auto size-3.5" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DueDateMenu({
  dueDate,
  onChange,
  triggerClassName,
}: {
  dueDate: string | null;
  onChange: (dueDate: string | null) => void;
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const pick = (next: string | null) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={triggerClassName}>
          <Icon name="Clock" className="size-3.5 shrink-0" />
          {dueDate ? formatDueDate(dueDate) : "Set due date"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 p-2">
        <div className="flex flex-col">
          {DUE_DATE_PRESETS.map(([label, days]) => (
            <button
              key={label}
              type="button"
              className="flex items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
              onClick={() => pick(localIsoDate(days))}
            >
              {label}
              <span className="text-xs text-muted-foreground">
                {formatDueDate(localIsoDate(days))}
              </span>
            </button>
          ))}
          <input
            type="date"
            aria-label="Due date"
            className="mt-1 h-7 rounded-md border border-input bg-transparent px-2 text-sm text-foreground"
            value={dueDate ?? ""}
            onChange={(event) => {
              if (event.target.value) pick(event.target.value);
            }}
          />
          {dueDate ? (
            <button
              type="button"
              className="mt-1 flex items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              onClick={() => pick(null)}
            >
              <Icon name="X" className="size-3.5" />
              Remove due date
            </button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function LabelsMenu({
  projectId,
  labelIds,
  labels,
  onChange,
  children,
}: {
  projectId: string;
  labelIds: readonly string[];
  labels: readonly Label[] | undefined;
  onChange: (labelIds: string[]) => void;
  children: React.ReactNode;
}) {
  const rpc = useTasksRpc();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const deleteLabel = async (labelId: string) => {
    setConfirmDeleteId(null);
    await rpc.call("deleteLabel", { labelId });
  };

  const toggle = (labelId: string) => {
    const next = labelIds.includes(labelId)
      ? labelIds.filter((id) => id !== labelId)
      : [...labelIds, labelId];
    onChange(next);
  };

  const createLabel = async (name: string) => {
    if (!name || creating) return;
    setCreating(true);
    try {
      const { label } = await rpc.call("createLabel", {
        projectId,
        name,
        color: DEFAULT_COLOR,
      });
      onChange([...labelIds, label.id]);
      setQuery("");
    } finally {
      setCreating(false);
    }
  };

  const labelList = labels ?? [];
  return (
    <Popover
      onOpenChange={(open) => {
        if (open) return;
        setQuery("");
        setConfirmDeleteId(null);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <Command>
          <CommandInput
            placeholder="Add labels…"
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            <CommandEmpty
              className={query.trim() !== "" ? "p-1 text-left" : undefined}
            >
              {query.trim() !== "" ? (
                <button
                  type="button"
                  disabled={creating}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                  onClick={() => void createLabel(query.trim())}
                >
                  <Icon name="Plus" className="size-3.5" />
                  Create “{query.trim()}”
                </button>
              ) : (
                "No labels in this project."
              )}
            </CommandEmpty>
            {labels !== undefined && labelList.length === 0 ? (
              <CommandGroup>
                <CommandItem
                  disabled={creating}
                  onSelect={() => {
                    const name = query.trim();
                    if (name) void createLabel(name);
                  }}
                >
                  <Icon name="Plus" className="size-3.5" />
                  New label{query.trim() ? ` “${query.trim()}”` : "…"}
                </CommandItem>
              </CommandGroup>
            ) : null}
            {labelList.length > 0 ? (
              <CommandGroup>
                {labelList.map((label) => (
                  <CommandItem
                    key={label.id}
                    value={label.name}
                    onSelect={() => toggle(label.id)}
                  >
                    <span className="flex-1">{label.name}</span>
                    {labelIds.includes(label.id) ? (
                      <Icon name="Check" className="size-3.5" />
                    ) : null}
                    <button
                      type="button"
                      aria-label={
                        confirmDeleteId === label.id
                          ? `Confirm delete label ${label.name}`
                          : `Delete label ${label.name}`
                      }
                      className={cn(
                        "flex h-5 cursor-pointer items-center justify-center rounded-sm px-1 text-xs text-muted-foreground hover:bg-state-hover hover:text-destructive",
                        confirmDeleteId === label.id && "text-destructive",
                      )}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (confirmDeleteId === label.id) {
                          void deleteLabel(label.id);
                        } else {
                          setConfirmDeleteId(label.id);
                        }
                      }}
                    >
                      {confirmDeleteId === label.id ? (
                        "Delete?"
                      ) : (
                        <Icon name="Trash2" className="size-3.5" />
                      )}
                    </button>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function folderName(path: string): string {
  const segments = path.split(/[\\/]+/).filter((segment) => segment !== "");
  return segments[segments.length - 1] ?? path;
}

const PROJECT_SEARCH_MIN_OPTIONS = 5;

export function DispatchTargetMenu({
  project,
  bbProjects,
  onError,
  triggerClassName,
}: {
  project: Project;
  bbProjects: readonly BbProjectOption[];
  onError: (message: string) => void;
  triggerClassName: string;
}) {
  const rpc = useTasksRpc();
  const sdk = useSdk();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [pickerUnavailable, setPickerUnavailable] = useState(false);
  const linkedBbProjectId = project.linkedBbProjectId;
  const linkedName = bbProjects.find(
    (candidate) => candidate.id === linkedBbProjectId,
  )?.name;

  const visibleProjects = bbProjects.filter((candidate) =>
    candidate.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const save = async (linkedId: string | null) => {
    if (saving) return;
    setSaving(true);
    try {
      await rpc.call("updateProject", {
        projectId: project.id,
        linkedBbProjectId: linkedId,
      });
      setOpen(false);
    } catch (saveError) {
      onError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const addFolder = async (rawPath: string) => {
    const path = rawPath.trim();
    if (saving || path === "") return;
    setSaving(true);
    try {
      const { bbProject } = await rpc.call("createBbProject", {
        path,
        name: folderName(path),
      });
      await rpc.call("updateProject", {
        projectId: project.id,
        linkedBbProjectId: bbProject.id,
      });
      setNewPath("");
      setOpen(false);
    } catch (saveError) {
      onError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const chooseFolder = async () => {
    if (saving) return;
    let picked: string | null;
    try {
      const { primaryHostId } = await sdk.system.config();
      if (primaryHostId === null) throw new Error("No primary machine");
      picked = (
        await sdk.hosts.pickFolder({
          hostId: primaryHostId,
          clientHostId: primaryHostId,
        })
      ).path;
    } catch {
      setPickerUnavailable(true);
      return;
    }
    if (picked) await addFolder(picked);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) setSearch("");
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Edit default local folder"
          className={triggerClassName}
        >
          <Icon name="Folder" className="size-3.5 shrink-0" />
          {linkedBbProjectId !== null ? (
            <span className="truncate" title={linkedBbProjectId}>
              {linkedName ?? linkedBbProjectId}
            </span>
          ) : (
            <span className="truncate text-muted-foreground">
              Set default folder…
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Project"
        className="flex w-52 flex-col overflow-hidden p-0"
      >
        <Command label="Search projects" shouldFilter={false}>
          {bbProjects.length > PROJECT_SEARCH_MIN_OPTIONS ? (
            <CommandInput
              aria-label="Search projects"
              placeholder="Search projects"
              value={search}
              onValueChange={setSearch}
              className="h-8 text-xs"
            />
          ) : null}
          <CommandList>
            {visibleProjects.length > 0 ? (
              <CommandGroup heading="Project">
                <div className="max-h-[calc(7.5*1.625rem)] overflow-y-auto overscroll-contain text-xs">
                  {visibleProjects.map((candidate) => (
                    <CommandItem
                      key={candidate.id}
                      value={candidate.id}
                      aria-current={
                        candidate.id === linkedBbProjectId ? "true" : undefined
                      }
                      disabled={saving}
                      onSelect={() => void save(candidate.id)}
                      className="py-[0.3125rem] text-xs"
                    >
                      <Icon
                        name="Folder"
                        className="size-4 text-muted-foreground"
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {candidate.name}
                      </span>
                      <Icon
                        name="Check"
                        className={cn(
                          "ml-auto size-4",
                          candidate.id === linkedBbProjectId
                            ? "opacity-100"
                            : "opacity-0",
                        )}
                        aria-hidden
                      />
                    </CommandItem>
                  ))}
                </div>
              </CommandGroup>
            ) : null}
            {search.trim() !== "" && visibleProjects.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                No projects found
              </div>
            ) : null}
            <div className="shrink-0">
              {bbProjects.length > 0 ? <CommandSeparator /> : null}
              <CommandGroup>
                <CommandItem
                  value="new-project"
                  disabled={saving}
                  onSelect={() => void chooseFolder()}
                  className="py-[0.3125rem] text-xs"
                >
                  <Icon
                    name="FolderPlus"
                    className="size-4 text-muted-foreground"
                    aria-hidden
                  />
                  New project
                </CommandItem>
                {linkedBbProjectId !== null ? (
                  <CommandItem
                    value="no-project"
                    disabled={saving}
                    onSelect={() => void save(null)}
                    className="py-[0.3125rem] text-xs"
                  >
                    <Icon
                      name="FolderMinus"
                      className="size-4 text-muted-foreground"
                      aria-hidden
                    />
                    Don&apos;t link a folder
                  </CommandItem>
                ) : null}
              </CommandGroup>
            </div>
          </CommandList>
        </Command>
        {pickerUnavailable ? (
          <div className="flex items-center gap-1.5 border-t border-border p-2">
            <Input
              aria-label="New local folder path"
              placeholder="Folder picker unavailable: /path/to/dir"
              value={newPath}
              className="h-8 text-xs"
              disabled={saving}
              onChange={(event) => setNewPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void addFolder(newPath);
              }}
            />
            <Button
              variant="secondary"
              size="sm"
              className="h-8"
              disabled={saving || newPath.trim() === ""}
              onClick={() => void addFolder(newPath)}
            >
              Add
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export const RAIL_ROW_CLASS =
  "-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-state-hover";

export function PropertiesRail({
  task,
  project,
  labels,
  threads,
  presets,
  onUpdate,
  onError,
  className,
}: TaskPropertiesProps & {
  presets: Preset[] | undefined;
  onError: (message: string) => void;
  className?: string;
}) {
  const taskLabels = (labels ?? []).filter((label) =>
    task.labelIds.includes(label.id),
  );
  const active = threads.filter(isActiveThread);
  const bbProjects = useTasksQuery(
    async (query) => (await query.call("listBbProjects")).bbProjects,
    ["projects:changed"],
  );
  return (
    <aside
      aria-label="Properties"
      className={cn("w-50 shrink-0 py-10 pl-2 pr-3", className)}
    >
      <DoneToggle
        status={task.status}
        onChange={(status) => onUpdate({ status })}
        triggerClassName={RAIL_ROW_CLASS}
      />
      <PriorityMenu
        priority={task.priority}
        onChange={(priority) => onUpdate({ priority })}
        triggerClassName={RAIL_ROW_CLASS}
      />
      <DueDateMenu
        dueDate={task.dueDate}
        onChange={(dueDate) => onUpdate({ dueDate })}
        triggerClassName={RAIL_ROW_CLASS}
      />

      <div className="mb-1 mt-3 text-2xs font-semibold text-muted-foreground">
        Labels
      </div>
      <div className="flex flex-wrap items-center gap-1 py-0.5">
        {taskLabels.map((label) => (
          <LabelChip
            key={label.id}
            label={label}
            onRemove={() =>
              onUpdate({
                labelIds: task.labelIds.filter((id) => id !== label.id),
              })
            }
          />
        ))}
        <LabelsMenu
          projectId={task.projectId}
          labelIds={task.labelIds}
          labels={labels}
          onChange={(labelIds) => onUpdate({ labelIds })}
        >
          <button
            type="button"
            aria-label="Edit labels"
            className="inline-flex items-center rounded-md border border-dashed border-border px-1.5 py-0.5 text-muted-foreground hover:border-input hover:text-foreground"
          >
            <Icon name="Plus" className="size-3" />
          </button>
        </LabelsMenu>
      </div>

      <div className="mb-1 mt-3 text-2xs font-semibold text-muted-foreground">
        Project
      </div>
      <div className="flex items-center gap-2 py-0.5 text-sm">
        <span
          aria-hidden
          className="size-3 shrink-0 rounded-sm"
          style={{ backgroundColor: project?.color }}
        />
        <span className="truncate">{project?.name ?? "…"}</span>
      </div>

      <div className="mb-1 mt-3 text-2xs font-semibold text-muted-foreground">
        Default local folder
      </div>
      {project !== undefined ? (
        <DispatchTargetMenu
          project={project}
          bbProjects={bbProjects.data ?? []}
          onError={onError}
          triggerClassName={RAIL_ROW_CLASS}
        />
      ) : (
        <div className="py-0.5 text-sm text-muted-foreground">…</div>
      )}

      <div className="mt-2.5 py-0.5">
        <DispatchControl
          taskId={task.id}
          presets={presets}
          onError={onError}
          align="start"
          className="w-full"
        />
      </div>

      <div className="mb-1 mt-3 text-2xs font-semibold text-muted-foreground">
        Agents
      </div>
      <div className="flex flex-col gap-1 py-0.5 text-xs">
        {active.length > 0 ? (
          active.map((thread) => (
            <span
              key={thread.id}
              className="flex items-center gap-1.5 font-medium text-success"
            >
              <span
                aria-hidden
                className="size-1.5 shrink-0 animate-pulse rounded-full bg-success"
              />
              <span className="truncate">
                {thread.presetName}{" "}
                {thread.liveStatus === "starting" ? "starting" : "working"}
              </span>
            </span>
          ))
        ) : (
          <span className="text-muted-foreground">none active</span>
        )}
      </div>
    </aside>
  );
}

export const CHIP_CLASS =
  "inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-0.5 text-xs text-foreground hover:border-input";

export function InlineProperties({
  task,
  labels,
  onUpdate,
  className,
}: Omit<TaskPropertiesProps, "project" | "threads"> & {
  className?: string;
}) {
  const taskLabels = (labels ?? []).filter((label) =>
    task.labelIds.includes(label.id),
  );
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <DoneToggle
        status={task.status}
        onChange={(status) => onUpdate({ status })}
        triggerClassName={CHIP_CLASS}
      />
      <PriorityMenu
        priority={task.priority}
        onChange={(priority) => onUpdate({ priority })}
        triggerClassName={CHIP_CLASS}
      />
      <DueDateMenu
        dueDate={task.dueDate}
        onChange={(dueDate) => onUpdate({ dueDate })}
        triggerClassName={CHIP_CLASS}
      />
      {taskLabels.map((label) => (
        <LabelChip
          key={label.id}
          label={label}
          onRemove={() =>
            onUpdate({
              labelIds: task.labelIds.filter((id) => id !== label.id),
            })
          }
        />
      ))}
      <LabelsMenu
        projectId={task.projectId}
        labelIds={task.labelIds}
        labels={labels}
        onChange={(labelIds) => onUpdate({ labelIds })}
      >
        <button
          type="button"
          aria-label="Edit labels"
          className="inline-flex items-center rounded-md border border-dashed border-border px-2 py-1 text-muted-foreground hover:border-input hover:text-foreground"
        >
          <Icon name="Plus" className="size-3" />
        </button>
      </LabelsMenu>
    </div>
  );
}
