import { useMemo } from "react";
import { experimental_useSidebarThreads } from "@get-bb/plugin-sdk/app";
import type { Project, ProjectThread } from "../../shared/contract.js";
import { EmptyState } from "../../components/empty-state.js";
import { ThreadLink } from "../tasks/thread-link.js";
import type { ListGrouping } from "./grouping-preference.js";
import { cn } from "@/lib/utils";

export function GroupingToggle({
  grouping,
  onChange,
}: {
  grouping: ListGrouping;
  onChange: (grouping: ListGrouping) => void;
}) {
  const segment = (mode: ListGrouping, label: string) => (
    <button
      type="button"
      onClick={() => onChange(mode)}
      aria-pressed={grouping === mode}
      className={cn(
        "rounded-sm px-2 py-0.5 text-xs max-md:pointer-coarse:py-1.5",
        grouping === mode
          ? "bg-background text-foreground shadow-2xs"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
  return (
    <div
      role="group"
      aria-label="Group by"
      className="flex w-fit items-center rounded-md bg-muted p-0.5"
    >
      {segment("projects", "Projects")}
      {segment("threads", "Threads")}
    </div>
  );
}

export function ThreadsList({
  projects,
  threadsByProject,
  busyThreadIds,
}: {
  projects: readonly Project[];
  threadsByProject: ReadonlyMap<string, ProjectThread[]> | undefined;
  busyThreadIds: ReadonlySet<string>;
}) {
  const { threads } = experimental_useSidebarThreads();
  const rows = useMemo(() => {
    const projectByThread = new Map<string, Project>();
    for (const project of projects) {
      for (const attached of threadsByProject?.get(project.id) ?? []) {
        projectByThread.set(attached.threadId, project);
      }
    }
    return threads
      .filter((thread) => !thread.isHidden && !thread.isArchived)
      .sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id))
      .map((thread) => ({
        thread,
        project: projectByThread.get(thread.id) ?? null,
      }));
  }, [projects, threadsByProject, threads]);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon="MessageSquare"
        title="No threads yet"
        description="Start a thread and it will show up here."
      />
    );
  }
  return (
    <div data-threads-list className="flex flex-col gap-3 px-2.5 py-2">
      {rows.map(({ thread, project }) => {
        const working = busyThreadIds.has(thread.id);
        return (
          <div
            key={thread.id}
            data-project-thread-id={thread.id}
            className="flex min-w-0 flex-col"
          >
            <ThreadLink
              threadId={thread.id}
              title={thread.displayTitle}
              statusLabel={working ? "Working" : null}
              working={working}
              className="text-foreground"
            />
            {project === null ? null : (
              <span className="truncate pl-5.5 text-2xs text-subtle-foreground">
                {project.name}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
