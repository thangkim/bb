import { useRef, type ReactNode } from "react";
import { DetailToasts, type DetailToast } from "./toast.js";
import { Icon } from "@/components/ui/icon";

export function DetailLayout({
  rail,
  toasts,
  onDismissToast,
  children,
}: {
  rail: ReactNode;
  toasts: DetailToast[];
  onDismissToast: (id: number) => void;
  children: ReactNode;
}) {
  return (
    <div className="@container flex min-h-full flex-col">
      <div className="flex flex-1 items-stretch">
        <div className="mx-auto w-full min-w-0 max-w-[55rem] flex-1 px-4 pb-8 pt-4">
          {children}
        </div>
        {rail}
      </div>
      <DetailToasts toasts={toasts} onDismiss={onDismissToast} />
    </div>
  );
}

export function DetailFileActions({
  leading,
  onPickFiles,
}: {
  leading?: ReactNode;
  onPickFiles: (files: File[]) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="mb-1 mt-3 flex items-center gap-1">
      {leading}
      <button
        type="button"
        title="Insert file into description"
        aria-label="Insert file"
        className="flex size-6.5 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground"
        onClick={() => fileInputRef.current?.click()}
      >
        <Icon name="Paperclip" className="size-4" />
      </button>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          onPickFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </div>
  );
}
