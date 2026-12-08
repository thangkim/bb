import type {
  Priority,
  TaskPullRequest,
  ProjectStatus,
  TaskThread,
} from "../../shared/contract.js";
import type { IconName } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const STATUS_COLORS: Record<ProjectStatus, string> = {
  backlog: "var(--muted-foreground)",
  todo: "var(--muted-foreground)",
  in_progress: "var(--attention)",
  in_review: "var(--color-purple-500)",
  done: "var(--success)",
  canceled: "var(--muted-foreground)",
};

export function StatusIcon({
  status,
  className,
}: {
  status: ProjectStatus;
  className?: string;
}) {
  const color = STATUS_COLORS[status];
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden
      className={cn("size-3.5 shrink-0", className)}
    >
      {status === "backlog" ? (
        <circle
          cx="7"
          cy="7"
          r="5.4"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeDasharray="1.8 2"
        />
      ) : null}
      {status === "todo" ? (
        <circle
          cx="7"
          cy="7"
          r="5.4"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
        />
      ) : null}
      {status === "in_progress" || status === "in_review" ? (
        <>
          <circle
            cx="7"
            cy="7"
            r="5.4"
            fill="none"
            stroke={color}
            strokeWidth="1.6"
          />
          {status === "in_progress" ? (
            <path d="M7 7 L7 2.4 A4.6 4.6 0 0 1 11.2 9.5 Z" fill={color} />
          ) : (
            <path d="M7 7 L7 2.4 A4.6 4.6 0 1 1 2.4 7 Z" fill={color} />
          )}
        </>
      ) : null}
      {status === "done" ? (
        <>
          <circle cx="7" cy="7" r="6" fill={color} />
          <path
            d="M4.4 7.2 l1.8 1.8 3.4-3.8"
            stroke="var(--canvas)"
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
          />
        </>
      ) : null}
      {status === "canceled" ? (
        <>
          <circle cx="7" cy="7" r="6" fill={color} />
          <path
            d="M5 5 l4 4 M9 5 l-4 4"
            stroke="var(--canvas)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : null}
    </svg>
  );
}

export const THREAD_STATUS_META: Record<
  TaskThread["liveStatus"],
  { label: string; dotClassName: string; textClassName: string }
> = {
  starting: {
    label: "Starting",
    dotClassName: "bg-attention animate-pulse",
    textClassName: "text-attention",
  },
  working: {
    label: "Working",
    dotClassName: "bg-success animate-pulse",
    textClassName: "text-success",
  },
  idle: {
    label: "Idle",
    dotClassName: "bg-muted-foreground",
    textClassName: "text-muted-foreground",
  },
  completed: {
    label: "Completed",
    dotClassName: "bg-muted",
    textClassName: "text-muted-foreground",
  },
  failed: {
    label: "Failed",
    dotClassName: "bg-destructive",
    textClassName: "text-destructive",
  },
};

export const PR_STATE_META: Record<
  TaskPullRequest["state"],
  { label: string; icon: IconName; textClassName: string }
> = {
  open: {
    label: "Open",
    icon: "GitPullRequestArrow",
    textClassName: "text-success",
  },
  draft: {
    label: "Draft",
    icon: "GitPullRequestDraft",
    textClassName: "text-muted-foreground",
  },
  merged: {
    label: "Merged",
    icon: "GitMerge",
    textClassName: "text-pr-merged",
  },
  closed: {
    label: "Closed",
    icon: "GitPullRequestClosed",
    textClassName: "text-destructive",
  },
};

export function isActiveThread(thread: TaskThread): boolean {
  return thread.liveStatus === "starting" || thread.liveStatus === "working";
}

export function formatRelativeTime(iso: string): string {
  const then = new Date(iso).valueOf();
  if (Number.isNaN(then)) return "";
  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function formatDueDate(dueDate: string): string {
  const parsed = new Date(`${dueDate}T00:00:00`);
  if (Number.isNaN(parsed.valueOf())) return dueDate;
  const sameYear = parsed.getFullYear() === new Date().getFullYear();
  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}
