import { useRef, type ReactNode } from "react";
import type { Attachment } from "../../shared/contract.js";
import { AttachmentsGrid } from "./attachments.js";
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

export function DetailAttachments({
  attachments,
  leading,
  onPickFiles,
  onRemove,
  onError,
}: {
  attachments: Attachment[];
  leading?: ReactNode;
  onPickFiles: (files: FileList | null) => void | Promise<void>;
  onRemove: (attachment: Attachment) => Promise<void>;
  onError: (message: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="mb-1 mt-3 flex items-center gap-1">
        {leading}
        <button
          type="button"
          title="Attach file"
          aria-label="Attach file"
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
            void onPickFiles(event.target.files);
            event.target.value = "";
          }}
        />
      </div>
      <AttachmentsGrid
        attachments={attachments}
        onRemove={onRemove}
        onError={onError}
      />
    </>
  );
}
