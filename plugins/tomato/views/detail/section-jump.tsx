import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export interface JumpSection {
  id: string;
  label: string;
  count?: string;
}

export function sectionAnchorId(scope: string, key: string): string {
  return `${scope}-${key}`;
}

export function SectionJumpBar({
  sections,
}: {
  sections: readonly JumpSection[];
}) {
  const [active, setActive] = useState<string | null>(null);
  const idsKey = sections.map((section) => section.id).join("|");

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const first = idsKey.split("|").find((id) => visible.has(id));
        if (first !== undefined) setActive(first);
      },
      { rootMargin: "-40px 0px -55% 0px" },
    );
    for (const id of idsKey.split("|")) {
      const element = document.getElementById(id);
      if (element !== null) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [idsKey]);

  return (
    <nav
      aria-label="Sections"
      className="sticky top-0 z-10 -mx-4 -mt-4 mb-4 flex items-center gap-1 overflow-x-auto bg-[var(--detail-surface,var(--background))] px-4 py-1.5"
    >
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          aria-current={active === section.id ? "true" : undefined}
          className={cn(
            "shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-xs max-md:pointer-coarse:py-1.5",
            active === section.id
              ? "bg-muted font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => {
            document
              .getElementById(section.id)
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
            setActive(section.id);
          }}
        >
          {section.label}
          {section.count !== undefined ? (
            <span className="ml-1 tabular-nums text-subtle-foreground">
              {section.count}
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}
