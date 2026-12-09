import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  experimental_useAppPanel,
  experimental_useFixedTabTarget,
  Markdown,
} from "@get-bb/plugin-sdk/app";
import {
  attachmentDownloadUrl,
  isMarkdownAttachment,
} from "../../shared/attachments.js";
import {
  ATTACHMENT_PREVIEW_TAB,
  type AttachmentPreviewTarget,
} from "../../shared/preview-tab.js";
import type { Attachment } from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import { formatFileSize } from "../activity/time.js";
import { EmptyState } from "../../components/empty-state.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { ZoomableImage } from "../../components/zoomable-image.js";

let tokenPromise: Promise<string> | null = null;

function pluginToken(): Promise<string> {
  tokenPromise ??= (async () => {
    const response = await fetch("/api/v1/plugins/tomato/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const json: unknown = await response.json().catch(() => null);
    const token =
      json && typeof json === "object" && "token" in json
        ? (json as { token: unknown }).token
        : undefined;
    if (!response.ok || typeof token !== "string") {
      throw new Error(`failed to fetch plugin token (HTTP ${response.status})`);
    }
    return token;
  })();
  tokenPromise.catch(() => {
    tokenPromise = null;
  });
  return tokenPromise;
}

export type AttachmentOwnerRef =
  | { projectId: string }
  | { taskId: string }
  | { commentId: string };

export async function uploadAttachment(
  file: File,
  owner: AttachmentOwnerRef,
): Promise<{ attachmentId: string; url: string }> {
  const token = await pluginToken();
  const query = new URLSearchParams({
    ...owner,
    fileName: file.name || "attachment",
    mime: file.type || "application/octet-stream",
  });
  const response = await fetch(
    `/api/v1/plugins/tomato/http/attachments/upload?${query.toString()}`,
    {
      method: "POST",
      headers: { "x-bb-plugin-token": token },
      body: file,
    },
  );
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      json && typeof json === "object" && "error" in json
        ? String((json as { error: unknown }).error)
        : `upload failed (HTTP ${response.status})`;
    throw new Error(message);
  }
  const result = json as { attachmentId: string; url: string };
  return { attachmentId: result.attachmentId, url: result.url };
}

function useEscapeToClose(onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);
}

export function canPreviewAttachment(attachment: Attachment): boolean {
  return attachment.isImage || isMarkdownAttachment(attachment);
}

export function AttachmentPreview({
  attachment,
  onClose,
}: {
  attachment: Attachment;
  onClose: () => void;
}) {
  return attachment.isImage ? (
    <Lightbox attachment={attachment} onClose={onClose} />
  ) : (
    <MarkdownViewer
      key={attachment.id}
      attachment={attachment}
      onClose={onClose}
    />
  );
}

type MarkdownSource =
  | { kind: "loading" }
  | { kind: "ready"; content: string }
  | { kind: "error"; message: string };

const PREVIEW_ICON_BUTTON_CLASS =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground";

function previewTarget(attachment: Attachment): AttachmentPreviewTarget {
  return {
    attachmentId: attachment.id,
    fileName: attachment.fileName,
    sizeBytes: attachment.sizeBytes,
  };
}

export function useOpenAttachmentInPanel(): (
  attachment: Attachment,
) => boolean {
  const appPanel = experimental_useAppPanel();
  return (attachment) =>
    isMarkdownAttachment(attachment) &&
    appPanel.openFixedTab({
      surface: { kind: "current" },
      tab: ATTACHMENT_PREVIEW_TAB,
      target: previewTarget(attachment),
    });
}

function MarkdownPreviewHeader({
  target,
  title,
  close,
}: {
  target: AttachmentPreviewTarget;
  title: ReactNode;
  close: ReactNode;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-secondary text-muted-foreground">
        <Icon name="File" className="size-3.5" />
      </span>
      {title}
      <span className="shrink-0 text-xs text-muted-foreground">
        {formatFileSize(target.sizeBytes)}
      </span>
      <a
        href={attachmentDownloadUrl(target.attachmentId)}
        download={target.fileName}
        aria-label={`Download ${target.fileName}`}
        title="Download"
        className={PREVIEW_ICON_BUTTON_CLASS}
      >
        <Icon name="Download" className="size-4" />
      </a>
      {close}
    </div>
  );
}

function MarkdownPreviewBody({ attachmentId }: { attachmentId: string }) {
  const [source, setSource] = useState<MarkdownSource>({ kind: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(attachmentDownloadUrl(attachmentId), {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`failed to load file (HTTP ${response.status})`);
        }
        const content = await response.text();
        if (!controller.signal.aborted) setSource({ kind: "ready", content });
      } catch (error) {
        if (controller.signal.aborted) return;
        setSource({ kind: "error", message: errorMessage(error) });
      }
    })();
    return () => controller.abort();
  }, [attachmentId]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
      {source.kind === "ready" ? (
        <Markdown content={source.content} />
      ) : source.kind === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {source.message}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Loading…</p>
      )}
    </div>
  );
}

function MarkdownViewer({
  attachment,
  onClose,
}: {
  attachment: Attachment;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        hideCloseButton
        aria-describedby={undefined}
        className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden p-0"
      >
        <MarkdownPreviewHeader
          target={previewTarget(attachment)}
          title={
            <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">
              {attachment.fileName}
            </DialogTitle>
          }
          close={
            <DialogClose
              aria-label="Close"
              className={PREVIEW_ICON_BUTTON_CLASS}
            >
              <Icon name="X" className="size-4" />
            </DialogClose>
          }
        />
        <MarkdownPreviewBody attachmentId={attachment.id} />
      </DialogContent>
    </Dialog>
  );
}

export function AttachmentPreviewTab() {
  const state = experimental_useFixedTabTarget(ATTACHMENT_PREVIEW_TAB);
  if (!state) {
    return (
      <EmptyState
        icon="File"
        title="No file open"
        description="Click a Markdown attachment on a task or project to read it here."
      />
    );
  }
  const { target } = state;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <MarkdownPreviewHeader
        target={target}
        title={
          <span
            title={target.fileName}
            className="min-w-0 flex-1 truncate text-sm font-medium"
          >
            {target.fileName}
          </span>
        }
        close={
          <button
            type="button"
            aria-label="Close file"
            className={PREVIEW_ICON_BUTTON_CLASS}
            onClick={state.clear}
          >
            <Icon name="X" className="size-4" />
          </button>
        }
      />
      <MarkdownPreviewBody
        key={`${state.sequence}:${target.attachmentId}`}
        attachmentId={target.attachmentId}
      />
    </div>
  );
}

function Lightbox({
  attachment,
  onClose,
}: {
  attachment: Attachment;
  onClose: () => void;
}) {
  useEscapeToClose(onClose);
  return createPortal(
    <div
      role="dialog"
      aria-label={attachment.fileName}
      className="fixed inset-0 z-50 flex flex-col items-center gap-3 overflow-hidden p-8"
      style={{ background: "color-mix(in oklab, var(--ink) 60%, transparent)" }}
      onClick={onClose}
    >
      <ZoomableImage
        src={attachmentDownloadUrl(attachment.id)}
        alt={attachment.fileName}
        className="rounded-md shadow-md"
      />
      <div className="relative z-10 flex max-w-full shrink-0 items-center gap-2 rounded-md bg-popover/90 px-3 py-1.5 text-xs text-popover-foreground shadow-md">
        <span className="max-w-72 truncate">{attachment.fileName}</span>
        <span className="text-muted-foreground">
          {formatFileSize(attachment.sizeBytes)}
        </span>
      </div>
      <button
        type="button"
        aria-label="Close"
        className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-md bg-popover/90 text-popover-foreground shadow-md hover:bg-popover"
        onClick={onClose}
      >
        <Icon name="X" className="size-4" />
      </button>
    </div>,
    document.body,
  );
}
