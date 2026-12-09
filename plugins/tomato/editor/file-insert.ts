import type { Editor } from "@tiptap/core";
import { MAX_ATTACHMENT_SIZE_BYTES } from "../shared/attachments.js";
import { errorMessage } from "../shared/errors.js";
import { formatFileSize } from "../views/activity/time.js";

export type UploadFile = (
  file: File,
) => Promise<{ url: string; attachmentId: string }>;

export interface InsertFilesOptions {
  upload: UploadFile;
  onError?: (message: string) => void;
}

const ATTACHMENT_DOWNLOAD_PATTERN =
  /\/api\/v1\/plugins\/tomato\/http\/attachments\/download\?attachmentId=([^&#\s]+)/u;

export function attachmentIdFromHref(href: string): string | null {
  const match = ATTACHMENT_DOWNLOAD_PATTERN.exec(href);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function fileLabel(file: File): string {
  return file.name || "attachment";
}

function insertUploaded(editor: Editor, file: File, url: string): void {
  if (editor.isDestroyed) return;
  const label = fileLabel(file);
  if (file.type.startsWith("image/")) {
    editor.chain().focus().setImage({ src: url, alt: label }).run();
    return;
  }
  editor
    .chain()
    .focus()
    .insertContent([
      {
        type: "text",
        text: label,
        marks: [{ type: "link", attrs: { href: url } }],
      },
      { type: "text", text: " " },
    ])
    .unsetMark("link")
    .run();
}

export async function insertFilesIntoEditor(
  editor: Editor,
  files: readonly File[],
  { upload, onError }: InsertFilesOptions,
): Promise<void> {
  for (const file of files) {
    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      onError?.(
        `"${fileLabel(file)}" is larger than ${formatFileSize(MAX_ATTACHMENT_SIZE_BYTES)}.`,
      );
      continue;
    }
    try {
      const result = await upload(file);
      insertUploaded(editor, file, result.url);
    } catch (error) {
      onError?.(
        `Could not upload "${fileLabel(file)}": ${errorMessage(error)}`,
      );
    }
  }
}
