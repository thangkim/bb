import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import ViewIcon from "@hugeicons/core-free-icons/ViewIcon";
import ViewOffIcon from "@hugeicons/core-free-icons/ViewOffIcon";
import { useSettings } from "@get-bb/plugin-sdk/app";
import type {
  Label,
  Project,
  ProjectThread,
  SidebarProjectSummary,
} from "../../shared/contract.js";
import { readShowCollapsedProjectThreads } from "../../shared/settings.js";
import { ProgressBar } from "../../components/progress-bar.js";
import { useActiveThread } from "../../components/active-thread.js";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { ItemRowCheckbox, ItemRowGrid } from "./item-row.js";
import {
  COLLAPSED_PROJECT_THREADS_STORAGE_KEY,
  EXPANDED_PROJECTS_STORAGE_KEY,
  usePersistedToggleSet,
} from "../../shell/collapse-state.js";
import { TaskChecklist } from "../tasks/checklist.js";
import { isReorderDragIn } from "../tasks/reorder.js";
import {
  ProjectThreadActions,
  ProjectThreadLinks,
  withoutArchivedThreads,
} from "../tasks/project-threads.js";
import {
  isTaskDrag,
  PROJECT_DRAG_TYPE,
  readDraggedTask,
} from "../tasks/move-task.js";
import { useThreadDropTarget } from "../tasks/move-thread.js";
import { ActionTooltip, ICON_ACTION_CLASS } from "../tasks/thread-actions.js";
import {
  DueDateChip,
  ProjectContextMenu,
  type ProjectEditFn,
} from "./property-menus.js";

interface ProjectRowProps {
  project: Project;
  projects: readonly Project[] | undefined;
  summary: SidebarProjectSummary | undefined;
  labels: readonly Label[] | undefined;
  threads: readonly ProjectThread[];
  threadsError: string | null;
  busyThreadIds: ReadonlySet<string>;
  unarchivedThreadIds: ReadonlySet<string> | null;
  onEdit: ProjectEditFn;
  onComplete: () => void;
  onDelete: () => void;
  onOpen: () => void;
  onMoveTaskHere: (taskId: string) => void;
  onError: (message: string) => void;
  isLastInSection: boolean;
}

const HOVER_ONLY_CLASS =
  "opacity-0 transition-opacity group-hover/project:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100";

export function ProjectRow({
  project,
  projects,
  summary,
  labels,
  threads,
  threadsError,
  busyThreadIds,
  unarchivedThreadIds,
  onEdit,
  onComplete,
  onDelete,
  onOpen,
  onMoveTaskHere,
  onError,
  isLastInSection,
}: ProjectRowProps) {
  const [taskDragOver, setTaskDragOver] = useState(false);
  const threadDrop = useThreadDropTarget(
    { kind: "project", projectId: project.id },
    onError,
  );
  const [openMenu, setOpenMenu] = useState<"dueDate" | null>(null);
  const [expandedProjects, toggleProjectExpanded] = usePersistedToggleSet(
    EXPANDED_PROJECTS_STORAGE_KEY,
  );
  const expanded = expandedProjects.has(project.id);
  const [collapsedThreadProjects, toggleThreadsCollapsed] =
    usePersistedToggleSet(COLLAPSED_PROJECT_THREADS_STORAGE_KEY);
  const threadsCollapsed = collapsedThreadProjects.has(project.id);
  const threadsLabel = !expanded
    ? "Expand project"
    : threadsCollapsed
      ? "Show threads"
      : "Hide threads";
  const done = project.status === "done";
  const working = (summary?.activeAgentCount ?? 0) > 0;
  const activeThreadProject = useActiveThread().projectIds.has(project.id);
  const visibleThreads = withoutArchivedThreads(threads, unarchivedThreadIds);
  const showCollapsedThreads = readShowCollapsedProjectThreads(
    useSettings().values,
  );
  const showThreads = expanded || showCollapsedThreads;
  const hasThreadLinks =
    showThreads && (visibleThreads.length > 0 || threadsError !== null);

  return (
    <ProjectContextMenu project={project} onEdit={onEdit} onDelete={onDelete}>
      <div
        data-project-id={project.id}
        data-task-drop-target={taskDragOver || undefined}
        data-thread-drop-target={threadDrop.over || undefined}
        data-thread-drop-owner={threadDrop.props["data-thread-drop-owner"]}
        data-active-thread-project={activeThreadProject || undefined}
        onDragOver={(event) => {
          threadDrop.props.onDragOver(event);
          if (
            !isTaskDrag(event.dataTransfer) ||
            isReorderDragIn(event.dataTransfer, "task", project.id)
          ) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "move";
          setTaskDragOver(true);
        }}
        onDragLeave={(event) => {
          threadDrop.props.onDragLeave(event);
          const next = event.relatedTarget;
          if (next instanceof Node && event.currentTarget.contains(next)) {
            return;
          }
          setTaskDragOver(false);
        }}
        onDrop={(event) => {
          threadDrop.props.onDrop(event);
          const dragged = readDraggedTask(event.dataTransfer);
          if (dragged === null) return;
          event.preventDefault();
          event.stopPropagation();
          setTaskDragOver(false);
          if (dragged.projectId !== project.id) onMoveTaskHere(dragged.taskId);
        }}
        className={cn(
          "group/project relative w-full text-left",
          activeThreadProject ? "bg-surface-selected" : "hover:bg-state-hover",
          !isLastInSection && "border-b border-border-hairline",
          (taskDragOver || threadDrop.over) &&
            "bg-surface-selected outline-2 -outline-offset-2 outline-dashed outline-input",
        )}
      >
        {activeThreadProject ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-timeline-accent"
          />
        ) : null}
        <ItemRowGrid
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(PROJECT_DRAG_TYPE, project.id);
            event.dataTransfer.effectAllowed = "move";
          }}
          className="pb-3 pl-3.5 pr-0.5 pt-2"
          expanded={expanded}
          expandLabel={`${expanded ? "Collapse" : "Expand"} ${project.name}`}
          onToggleExpand={() => toggleProjectExpanded(project.id)}
          checkbox={
            <ItemRowCheckbox
              done={done}
              priority={project.priority}
              label={`Mark ${project.name} ${done ? "not done" : "done"}`}
              onToggle={() =>
                done ? onEdit(project, { status: "todo" }) : onComplete()
              }
            />
          }
          title={
            <button
              type="button"
              aria-label={`Open ${project.name} details`}
              onClick={onOpen}
              className="relative z-10 col-start-2 row-start-1 min-w-0 max-w-full cursor-pointer justify-self-start truncate rounded-sm p-0 pt-0.5 text-left text-sm hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {project.name}
            </button>
          }
          trailing={
            <>
              <ProgressBar
                done={summary?.doneTaskCount ?? 0}
                total={summary?.taskCount ?? 0}
                active={working}
                label="count"
                showBar={false}
                className="text-2xs text-subtle-foreground"
              />
              <button
                type="button"
                aria-expanded={expanded}
                aria-label={expanded ? "Hide tasks" : "Show tasks"}
                onClick={() => toggleProjectExpanded(project.id)}
                className={cn(
                  "flex size-5 cursor-pointer items-center justify-center rounded-sm p-0 transition-opacity hover:bg-state-active focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring group-hover/project:opacity-100 pointer-coarse:opacity-100",
                  !expanded && "opacity-0",
                  working ? "text-timeline-accent" : "text-muted-foreground",
                )}
              >
                <Icon
                  name={expanded ? "ChevronUp" : "ChevronDown"}
                  className="size-3.5"
                />
              </button>
            </>
          }
          meta={
            !expanded && project.dueDate === null ? null : (
              <>
                <DueDateChip
                  dueDate={project.dueDate}
                  onChange={(dueDate) => onEdit(project, { dueDate })}
                  open={openMenu === "dueDate"}
                  onOpenChange={(next) => setOpenMenu(next ? "dueDate" : null)}
                  className={cn(
                    "border-0 hover:bg-state-hover",
                    project.dueDate === null
                      ? "size-5 justify-center px-0"
                      : "px-1",
                  )}
                />
                <ProjectThreadActions
                  projectId={project.id}
                  linked={project.linkedBbProjectId !== null}
                  threads={threads}
                  onError={onError}
                  compact
                  className={cn("gap-0.5", !expanded && HOVER_ONLY_CLASS)}
                >
                  {visibleThreads.length > 0 ? (
                    <ActionTooltip label={threadsLabel}>
                      <button
                        type="button"
                        aria-label={threadsLabel}
                        onClick={() =>
                          expanded
                            ? toggleThreadsCollapsed(project.id)
                            : toggleProjectExpanded(project.id)
                        }
                        className={ICON_ACTION_CLASS}
                      >
                        <HugeiconsIcon
                          icon={threadsCollapsed ? ViewOffIcon : ViewIcon}
                          className="size-3.5 shrink-0"
                        />
                      </button>
                    </ActionTooltip>
                  ) : null}
                </ProjectThreadActions>
              </>
            )
          }
        />
        {hasThreadLinks || expanded ? (
          <div className="pb-3 pl-10.5 pr-3.5">
            {hasThreadLinks && !threadsCollapsed ? (
              <ProjectThreadLinks
                projectId={project.id}
                threads={visibleThreads}
                error={threadsError}
                busyThreadIds={busyThreadIds}
                className={expanded ? "mb-1 pb-1.5" : undefined}
              />
            ) : null}
            {expanded ? (
              <TaskChecklist
                projectId={project.id}
                projects={projects}
                labels={labels}
                onError={onError}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </ProjectContextMenu>
  );
}
