import { useEffect, useId, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import CheckmarkSquare02Icon from "@hugeicons/core-free-icons/CheckmarkSquare02Icon";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import type {
  Project,
  ProjectStatus,
  Priority,
} from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import {
  useMentionItems,
  useProjects,
  useTasksQuery,
  useTasksRpc,
} from "../../shell/data.js";
import { useTasksNavigation } from "../../shell/routes.js";
import { TasksEditor } from "../../editor/tasks-editor.js";
import { ProgressBar } from "../../components/progress-bar.js";
import { EditableTitle } from "../detail/index.js";
import { useDescriptionFiles } from "../detail/description-files.js";
import { DetailFileActions, DetailLayout } from "../detail/layout.js";
import { SectionJumpBar, sectionAnchorId } from "../detail/section-jump.js";
import {
  createDescriptionSaver,
  type DescriptionSaver,
} from "../detail/description-save.js";
import {
  CHIP_CLASS,
  DispatchTargetMenu,
  DueDateMenu,
  PriorityMenu,
  ProjectStatusMenu,
  RAIL_ROW_CLASS,
} from "../detail/rail.js";
import { useDetailToasts } from "../detail/toast.js";
import {
  useProjectSummaries,
  useProjectTasks,
  useTaskListMeta,
} from "../list/data.js";
import { TaskChecklist, ThreadRow } from "../tasks/checklist.js";
import { cn } from "@/lib/utils";
import { ProjectThreadList } from "../tasks/project-threads.js";
import { useThreadDropTarget } from "../tasks/move-thread.js";
import { byRecentActivity, useThreadActivity } from "../tasks/thread-order.js";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import { Icon } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useLatestRef } from "../../components/use-latest-ref.js";

const DESCRIPTION_SAVE_DELAY_MS = 800;

interface ProjectUpdate {
  name?: string;
  description?: string;
  status?: ProjectStatus;
  priority?: Priority;
  dueDate?: string | null;
}

function ProjectProperties({
  project,
  triggerClassName,
  onUpdate,
}: {
  project: Project;
  triggerClassName: string;
  onUpdate: (update: ProjectUpdate) => void;
}) {
  return (
    <>
      <ProjectStatusMenu
        status={project.status}
        onChange={(status) => onUpdate({ status })}
        triggerClassName={triggerClassName}
      />
      <PriorityMenu
        priority={project.priority}
        onChange={(priority) => onUpdate({ priority })}
        triggerClassName={triggerClassName}
      />
      <DueDateMenu
        dueDate={project.dueDate}
        onChange={(dueDate) => onUpdate({ dueDate })}
        triggerClassName={triggerClassName}
      />
    </>
  );
}

function ProjectThreads({
  anchorId,
  projectId,
  linked,
  onError,
}: {
  anchorId: string;
  projectId: string;
  linked: boolean;
  onError: (message: string) => void;
}) {
  const tasks = useProjectTasks(projectId);
  const meta = useTaskListMeta(tasks.data);
  const activity = useThreadActivity();
  const rows = useMemo(() => {
    const tasksById = new Map(
      (tasks.data ?? []).map((task) => [task.id, task]),
    );
    const threads = (tasks.data ?? []).flatMap(
      (task) => meta.data?.get(task.id)?.threads ?? [],
    );
    return byRecentActivity(threads, activity).flatMap((thread) => {
      const task = tasksById.get(thread.taskId);
      return task ? [{ task, thread }] : [];
    });
  }, [tasks.data, meta.data, activity]);
  const threadDrop = useThreadDropTarget(
    { kind: "project", projectId },
    onError,
  );
  return (
    <section
      id={anchorId}
      className={cn(
        "-mx-1.5 mt-8 scroll-mt-10 rounded-md px-1.5",
        threadDrop.over &&
          "bg-surface-selected outline-2 -outline-offset-2 outline-dashed outline-input",
      )}
      data-thread-drop-target={threadDrop.over || undefined}
      {...threadDrop.props}
    >
      <h2 className="mb-2 text-xs font-semibold text-muted-foreground">
        Threads
      </h2>
      <ProjectThreadList
        projectId={projectId}
        linked={linked}
        onError={onError}
        className={rows.length > 0 ? "mb-1" : undefined}
      />
      <div className="flex flex-col gap-0.5">
        {rows.map(({ task, thread }) => (
          <div key={thread.id} className="flex min-w-0 items-start gap-2">
            <div className="min-w-0 flex-1">
              <ThreadRow thread={thread} />
            </div>
            <span className="max-w-[45%] shrink-0 truncate py-0.5 text-xs text-subtle-foreground">
              → {task.title}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProjectSkeleton() {
  return (
    <DelayedLoading>
      <div className="mx-auto w-full max-w-3xl px-8 py-12">
        <Skeleton className="mb-4 h-7 w-2/3" />
        <Skeleton className="mb-6 h-4 w-1/3" />
        <Skeleton className="mb-2 h-4 w-full" />
        <Skeleton className="mb-2 h-4 w-5/6" />
      </div>
    </DelayedLoading>
  );
}

function ProjectDetail({
  project,
  projects,
}: {
  project: Project;
  projects: readonly Project[];
}) {
  const rpc = useTasksRpc();
  const navigate = useBbNavigate();
  const { toasts, push, dismiss } = useDetailToasts();
  const summaries = useProjectSummaries();
  const summary = summaries.get(project.id);
  const mentionItems = useMentionItems();
  const labels = useTasksQuery(
    async (query) =>
      (await query.call("listLabels", { projectId: project.id })).labels,
    ["projects:changed"],
    [project.id],
  );
  const bbProjects = useTasksQuery(
    async (query) => (await query.call("listBbProjects")).bbProjects,
    ["projects:changed"],
  );
  const attachments = useTasksQuery(
    async (query) =>
      (await query.call("listAttachments", { projectId: project.id }))
        .attachments,
    ["projects:changed"],
    [project.id],
  );
  const descriptionFiles = useDescriptionFiles({
    owner: { projectId: project.id },
    attachments: attachments.data ?? [],
    onAttachmentsChanged: attachments.refresh,
    onError: push,
  });

  const [draft, setDraft] = useState<{ projectId: string; markdown: string }>();
  const rpcRef = useLatestRef(rpc);
  const pushRef = useLatestRef(push);
  const saverRef = useRef<DescriptionSaver | null>(null);
  saverRef.current ??= createDescriptionSaver({
    save: async (projectId, markdown) => {
      try {
        await rpcRef.current.call("updateProject", {
          projectId,
          description: markdown,
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, errorMessage: errorMessage(error) };
      }
    },
    onError: (message) => pushRef.current(message),
    delayMs: DESCRIPTION_SAVE_DELAY_MS,
  });
  useEffect(() => {
    return () => saverRef.current?.flush();
  }, [project.id]);

  const updateProject = async (update: ProjectUpdate) => {
    try {
      await rpc.call("updateProject", { projectId: project.id, ...update });
    } catch (error) {
      push(errorMessage(error));
    }
  };

  const descriptionValue =
    draft && draft.projectId === project.id
      ? draft.markdown
      : project.description;
  const done = summary?.doneTaskCount ?? 0;
  const total = summary?.taskCount ?? 0;
  const scope = useId();
  const anchors = {
    description: sectionAnchorId(scope, "description"),
    tasks: sectionAnchorId(scope, "tasks"),
    threads: sectionAnchorId(scope, "threads"),
  };
  const working = (summary?.activeAgentCount ?? 0) > 0;

  return (
    <DetailLayout
      toasts={toasts}
      onDismissToast={dismiss}
      rail={
        <aside className="hidden w-56 shrink-0 py-10 pl-2 pr-3 @[45rem]:block">
          <h2 className="mb-1.5 text-xs font-semibold text-muted-foreground">
            Properties
          </h2>
          <ProjectProperties
            project={project}
            triggerClassName={RAIL_ROW_CLASS}
            onUpdate={(update) => void updateProject(update)}
          />
          <div className="mb-1 mt-3 text-2xs font-semibold text-muted-foreground">
            Default local folder
          </div>
          <DispatchTargetMenu
            project={project}
            bbProjects={bbProjects.data ?? []}
            onError={push}
            triggerClassName={RAIL_ROW_CLASS}
          />
        </aside>
      }
    >
      <SectionJumpBar
        sections={[
          { id: anchors.description, label: "Description" },
          {
            id: anchors.tasks,
            label: "Tasks",
            count: total > 0 ? `${done}/${total}` : undefined,
          },
          { id: anchors.threads, label: "Threads" },
        ]}
      />

      <EditableTitle
        id={project.id}
        title={project.name}
        label="Project name"
        onSave={(name) => void updateProject({ name })}
      />

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <div className="contents @[45rem]:hidden">
          <ProjectProperties
            project={project}
            triggerClassName={CHIP_CLASS}
            onUpdate={(update) => void updateProject(update)}
          />
          <DispatchTargetMenu
            project={project}
            bbProjects={bbProjects.data ?? []}
            onError={push}
            triggerClassName={cn(CHIP_CLASS, "max-w-48")}
          />
        </div>
        <span className="flex items-center gap-1 text-xs text-subtle-foreground">
          <HugeiconsIcon
            icon={CheckmarkSquare02Icon}
            aria-hidden
            className="size-3.5 shrink-0"
          />
          <ProgressBar
            done={done}
            total={total}
            active={working}
            label="count"
            showBar={false}
          />
        </span>
      </div>

      <div id={anchors.description} className="scroll-mt-10">
        <TasksEditor
          value={descriptionValue}
          onChange={(markdown) => {
            setDraft({ projectId: project.id, markdown });
            saverRef.current?.onChange(project.id, markdown);
          }}
          variant="doc"
          className="min-h-16"
          placeholder="Describe the project… paste or drop images and files"
          {...descriptionFiles.editorProps}
          mentionItems={mentionItems}
          onOpenThread={(threadId) => navigate.toThread(threadId)}
        />

        {descriptionFiles.preview}

        <DetailFileActions onPickFiles={descriptionFiles.pickFiles} />
      </div>

      <section id={anchors.tasks} className="mt-6 scroll-mt-10">
        <h2 className="mb-1 text-xs font-semibold text-muted-foreground">
          Tasks
        </h2>
        <TaskChecklist
          projectId={project.id}
          projects={projects}
          labels={labels.data}
          onError={push}
          alwaysShowCompleted
        />
      </section>

      <ProjectThreads
        anchorId={anchors.threads}
        projectId={project.id}
        linked={project.linkedBbProjectId !== null}
        onError={push}
      />
    </DetailLayout>
  );
}

export function ProjectDetailView({ projectId }: { projectId: string }) {
  const projects = useProjects();
  const navigation = useTasksNavigation();
  const project = projects.data?.find((entry) => entry.id === projectId);

  if (projects.data === undefined) {
    return projects.error ? (
      <div className="flex h-full items-center justify-center p-6 text-sm text-destructive">
        {projects.error}
      </div>
    ) : (
      <ProjectSkeleton />
    );
  }
  if (project === undefined) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
        <Icon name="FileQuestion" className="size-5" />
        This project was not found.
        <button
          type="button"
          className="text-xs underline"
          onClick={() => navigation.go({ kind: "all" })}
        >
          Back to all projects
        </button>
      </div>
    );
  }
  return <ProjectDetail project={project} projects={projects.data} />;
}
