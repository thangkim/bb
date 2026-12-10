import {
  PRIORITIES,
  type Priority,
  type TaskStatus,
} from "../shared/contract.js";
import { PriorityIcon } from "../views/list/icons.js";
import { PRIORITY_LABELS } from "../views/list/lib.js";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import {
  formatDueDateChip,
  type QuickParseLabel,
  type QuickParseProject,
  type QuickParseResult,
} from "./parse.js";

const CHIP =
  "inline-flex h-6 items-center gap-1.5 rounded-md border border-input px-2 text-xs text-muted-foreground";

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "Todo",
  done: "Done",
};

export function ParsedChips({
  result,
  projects,
  labels,
  today,
  className,
}: {
  result: QuickParseResult;
  projects: readonly QuickParseProject[];
  labels: readonly QuickParseLabel[];
  today: Date;
  className?: string;
}) {
  const project =
    projects.find((candidate) => candidate.id === result.projectId) ?? null;
  const priority: Priority | null =
    result.priority !== null && PRIORITIES.includes(result.priority)
      ? result.priority
      : null;
  const matchedLabels = result.labelIds.flatMap((id) => {
    const label = labels.find((candidate) => candidate.id === id);
    return label === undefined ? [] : [label];
  });

  if (
    project === null &&
    priority === null &&
    result.dueDate === null &&
    result.status === null &&
    matchedLabels.length === 0
  ) {
    return null;
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {project === null ? null : (
        <span className={CHIP}>
          <Icon name="Folder" className="size-3" />
          {project.name}
          <span className="text-muted-foreground/70">{project.prefix}</span>
        </span>
      )}
      {priority === null ? null : (
        <span className={CHIP}>
          <PriorityIcon priority={priority} />
          {PRIORITY_LABELS[priority]}
        </span>
      )}
      {result.dueDate === null ? null : (
        <span className={CHIP}>
          <Icon name="Calendar" className="size-3" />
          {formatDueDateChip(result.dueDate, today)}
        </span>
      )}
      {result.status === null ? null : (
        <span className={CHIP}>{STATUS_LABELS[result.status]}</span>
      )}
      {matchedLabels.map((label) => (
        <span key={label.id} className={CHIP}>
          @{label.name}
        </span>
      ))}
    </div>
  );
}
