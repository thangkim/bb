import { useMemo } from "react";
import type { Project, ProjectThread } from "../../shared/contract.js";
import { EmptyState } from "../../components/empty-state.js";
import { ThreadLink } from "../tasks/thread-link.js";
import { byRecentActivity, useThreadActivity } from "../tasks/thread-order.js";
import { withoutArchivedThreads } from "../tasks/project-threads.js";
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
      className="flex items-center rounded-md bg-muted p-0.5"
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
  unarchivedThreadIds,
}: {
  projects: readonly Project[];
  threadsByProject: ReadonlyMap<string, ProjectThread[]> | undefined;
  busyThreadIds: ReadonlySet<string>;
  unarchivedThreadIds: ReadonlySet<string> | null;
}) {
  const activity = useThreadActivity();
  const rows = useMemo(() => {
    const all = projects.flatMap((project) =>
      withoutArchivedThreads(
        threadsByProject?.get(project.id) ?? [],
        unarchivedThreadIds,
      ).map((thread) => ({ thread, project })),
    );
    const projectByThread = new Map(
      all.map((row) => [row.thread.id, row.project]),
    );
    return byRecentActivity(
      all.map((row) => row.thread),
      activity,
    ).flatMap((thread) => {
      const project = projectByThread.get(thread.id);
      return project === undefined ? [] : [{ thread, project }];
    });
  }, [projects, threadsByProject, unarchivedThreadIds, activity]);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon="MessageSquare"
        title="No threads yet"
        description="Start a thread on a project and it will show up here."
      />
    );
  }
  return (
    <div data-threads-list className="flex flex-col gap-3 px-2.5 py-2">
      {rows.map(({ thread, project }) => {
        const working = busyThreadIds.has(thread.threadId);
        return (
          <div
            key={thread.id}
            data-project-thread-id={thread.threadId}
            className="flex min-w-0 flex-col"
          >
            <ThreadLink
              threadId={thread.threadId}
              title={thread.title}
              statusLabel={working ? "Working" : null}
              working={working}
              className="text-foreground"
            />
            <span className="truncate pl-5.5 text-2xs text-subtle-foreground">
              {project.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
