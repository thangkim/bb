import { useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

function TitleInput({
  title,
  label,
  onCommit,
  onCancel,
}: {
  title: string;
  label: string;
  onCommit: (title: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(title);
  const settled = useRef(false);
  const commit = () => {
    if (settled.current) return;
    settled.current = true;
    onCommit(value.trim());
  };
  return (
    <input
      autoFocus
      value={value}
      aria-label={label}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") commit();
        if (event.key === "Escape") {
          settled.current = true;
          onCancel();
        }
      }}
      onBlur={commit}
      className="h-5 min-w-0 flex-1 rounded-sm bg-transparent text-sm outline-none ring-1 ring-ring"
    />
  );
}

export function InlineTitle({
  title,
  openLabel,
  inputLabel,
  editing,
  onEditingChange,
  onOpen,
  onRename,
  titleClassName,
}: {
  title: string;
  openLabel: string;
  inputLabel: string;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onOpen: () => void;
  onRename: (title: string) => void;
  titleClassName?: string;
}) {
  if (editing) {
    return (
      <div className="relative z-10 col-start-2 row-start-1 min-w-0">
        <TitleInput
          title={title}
          label={inputLabel}
          onCommit={(next) => {
            onEditingChange(false);
            if (next !== "" && next !== title) onRename(next);
          }}
          onCancel={() => onEditingChange(false)}
        />
      </div>
    );
  }
  return (
    <div className="relative z-10 col-start-2 row-start-1 flex min-w-0 max-w-full items-center gap-1 justify-self-start">
      <button
        type="button"
        aria-label={openLabel}
        onClick={onOpen}
        className={cn(
          "min-w-0 max-w-full cursor-pointer truncate rounded-sm p-0 pt-0.5 text-left text-sm hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          titleClassName,
        )}
      >
        {title}
      </button>
      <button
        type="button"
        aria-label={`Rename ${title}`}
        onClick={() => onEditingChange(true)}
        className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-subtle-foreground opacity-0 transition-opacity hover:bg-state-hover hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring group-hover/item:opacity-100 pointer-coarse:opacity-100"
      >
        <Icon name="Edit" className="size-3" />
      </button>
    </div>
  );
}
