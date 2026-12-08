import type { DragEventHandler, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TaskCheckbox } from "./icons.js";
import type { Priority } from "../../shared/contract.js";

export function ItemRowCheckbox({
  done,
  priority,
  label,
  onToggle,
}: {
  done: boolean;
  priority: Priority;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      onClick={onToggle}
      className="relative z-10 col-start-1 row-start-1 mt-0.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm p-0 hover:bg-state-active focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <TaskCheckbox done={done} priority={priority} />
    </button>
  );
}

export function ItemRowDetailsButton({
  label,
  onOpen,
  revealClass,
}: {
  label: string;
  onOpen: () => void;
  revealClass: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className={cn(
        "relative z-10 ml-auto flex h-5 cursor-pointer items-center rounded-sm px-1.5 text-xs text-muted-foreground hover:bg-state-active hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        "opacity-0 transition-opacity focus-within:opacity-100 pointer-coarse:opacity-100",
        revealClass,
      )}
    >
      Details
    </button>
  );
}

export function ItemRowGrid({
  expandLabel,
  expanded,
  onToggleExpand,
  checkbox,
  title,
  trailing,
  meta,
  className,
  draggable,
  onDragStart,
}: {
  expandLabel: string;
  expanded: boolean;
  onToggleExpand: () => void;
  checkbox: ReactNode;
  title: ReactNode;
  trailing: ReactNode;
  meta: ReactNode | null;
  className?: string;
  draggable?: boolean;
  onDragStart?: DragEventHandler<HTMLDivElement>;
}) {
  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      className={cn(
        "relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1",
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={expandLabel}
        onClick={onToggleExpand}
        className="absolute inset-0 cursor-pointer rounded-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      />
      {checkbox}
      {title}
      <div className="relative z-10 col-start-3 row-start-1 mt-0.5 flex shrink-0 items-center gap-0">
        {trailing}
      </div>
      {meta === null ? null : (
        <div className="col-span-2 col-start-2 row-start-2 flex min-w-0 items-center gap-1.5 pr-3.5 text-xs text-subtle-foreground">
          {meta}
        </div>
      )}
    </div>
  );
}
