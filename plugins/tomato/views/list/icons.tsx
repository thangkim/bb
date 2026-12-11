import type { Priority, ProjectStatus } from "../../shared/contract.js";
import { cn } from "@/lib/utils";

const STATUS_COLOR_CLASS: Record<ProjectStatus, string> = {
  backlog: "text-subtle-foreground",
  todo: "text-subtle-foreground",
  in_progress: "text-blue-600 dark:text-blue-400",
  in_review: "text-purple-600 dark:text-purple-400",
  done: "text-success",
  canceled: "text-subtle-foreground",
};

export function StatusIcon({
  status,
  className,
}: {
  status: ProjectStatus;
  className?: string;
}) {
  const ring = (dashed: boolean) => (
    <circle
      cx="7"
      cy="7"
      r="5.4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      {...(dashed ? { strokeDasharray: "1.8 2" } : {})}
    />
  );
  const disc = <circle cx="7" cy="7" r="6" fill="currentColor" />;
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden
      className={cn("size-3.5 shrink-0", STATUS_COLOR_CLASS[status], className)}
    >
      {status === "backlog" ? ring(true) : null}
      {status === "todo" ? ring(false) : null}
      {status === "in_progress" ? (
        <>
          {ring(false)}
          <path d="M7 7 L7 2.4 A4.6 4.6 0 0 1 11.2 9.5 Z" fill="currentColor" />
        </>
      ) : null}
      {status === "in_review" ? (
        <>
          {ring(false)}
          <path d="M7 7 L7 2.4 A4.6 4.6 0 1 1 6.99 2.4 Z" fill="currentColor" />
        </>
      ) : null}
      {status === "done" ? (
        <>
          {disc}
          <path
            d="M4.4 7.2 l1.8 1.8 3.4-3.8"
            fill="none"
            stroke="var(--background)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </>
      ) : null}
      {status === "canceled" ? (
        <>
          {disc}
          <path
            d="M5 5 l4 4 M9 5 l-4 4"
            stroke="var(--background)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      ) : null}
    </svg>
  );
}

export function PriorityIcon({
  priority,
  className,
}: {
  priority: Priority;
  className?: string;
}) {
  return (
    <TaskCheckbox
      done={false}
      priority={priority}
      {...(className === undefined ? {} : { className })}
    />
  );
}

const PRIORITY_TAG_META: Record<
  Priority,
  { label: string; textClassName: string } | null
> = {
  urgent: { label: "P1", textClassName: "text-destructive" },
  high: { label: "P2", textClassName: "text-warning" },
  medium: { label: "P3", textClassName: "text-attention" },
  low: { label: "P4", textClassName: "text-muted-foreground" },
  none: null,
};

export function priorityTagLabel(priority: Priority): string | null {
  return PRIORITY_TAG_META[priority]?.label ?? null;
}

export function priorityTextClassName(priority: Priority): string {
  return PRIORITY_TAG_META[priority]?.textClassName ?? "text-muted-foreground";
}

export function PriorityTag({
  priority,
  className,
}: {
  priority: Priority;
  className?: string;
}) {
  const meta = PRIORITY_TAG_META[priority];
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-border px-1 text-2xs font-medium tabular-nums",
        meta ? meta.textClassName : "text-muted-foreground",
        className,
      )}
    >
      {meta ? meta.label : "–"}
    </span>
  );
}

export function TaskCheckbox({
  done,
  priority = "none",
  className,
}: {
  done: boolean;
  priority?: Priority;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 14 14"
      aria-hidden
      className={cn(
        "size-3.5 shrink-0",
        done
          ? "text-success"
          : (PRIORITY_TAG_META[priority]?.textClassName ??
              "text-subtle-foreground"),
        className,
      )}
    >
      {done ? (
        <>
          <rect
            x="0.5"
            y="0.5"
            width="13"
            height="13"
            rx="3.5"
            fill="currentColor"
          />
          <path
            d="M4 7.2 l2 2 4-4.4"
            fill="none"
            stroke="var(--background)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <rect
          x="1.1"
          y="1.1"
          width="11.8"
          height="11.8"
          rx="3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      )}
    </svg>
  );
}
