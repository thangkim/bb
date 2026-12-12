import type { RefObject } from "react";
import type { Project } from "../shared/contract.js";
import { priorityTextClassName } from "../views/list/icons.js";
import { cn } from "@/lib/utils";

export function ProjectDot({
  project,
  className,
}: {
  project: Pick<Project, "priority">;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2.5 shrink-0 rounded-sm bg-current",
        priorityTextClassName(project.priority),
        className,
      )}
    />
  );
}

export function matchProjects<T extends Pick<Project, "name" | "prefix">>(
  projects: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...projects];
  return projects.filter(
    (project) =>
      project.name.toLowerCase().includes(needle) ||
      project.prefix.toLowerCase().includes(needle),
  );
}

export function ProjectSearchInput({
  value,
  onChange,
  onPickFirst,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onPickFirst: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <input
      ref={inputRef}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget
            .closest<HTMLElement>('[role="menu"]')
            ?.querySelector<HTMLElement>('[role="menuitem"]')
            ?.focus();
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          onPickFirst();
          return;
        }
        if (event.key !== "Escape" && event.key !== "ArrowLeft") {
          event.stopPropagation();
        }
      }}
      placeholder="Search projects…"
      aria-label="Search projects"
      className="mb-1 w-full rounded-sm border border-input bg-transparent px-2 py-1 text-xs outline-none placeholder:text-subtle-foreground focus:border-ring"
    />
  );
}
