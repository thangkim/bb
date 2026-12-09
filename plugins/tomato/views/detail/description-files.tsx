import { useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import type { Attachment } from "../../shared/contract.js";
import { attachmentDownloadUrl } from "../../shared/attachments.js";
import {
  insertFilesIntoEditor,
  type UploadFile,
} from "../../editor/file-insert.js";
import {
  AttachmentPreview,
  canPreviewAttachment,
  uploadAttachment,
  useOpenAttachmentInPanel,
  type AttachmentOwnerRef,
} from "./attachments.js";

export interface DescriptionFiles {
  editorProps: {
    onUploadFile: UploadFile;
    onUploadError: (message: string) => void;
    onOpenAttachment: (attachmentId: string) => void;
    onEditorReady: (editor: Editor) => void;
  };
  pickFiles: (files: File[]) => void;
  preview: ReactNode;
}

function downloadAttachment(attachmentId: string, fileName?: string): void {
  const anchor = document.createElement("a");
  anchor.href = attachmentDownloadUrl(attachmentId);
  anchor.download = fileName ?? "";
  anchor.click();
}

export function useDescriptionFiles({
  owner,
  attachments,
  onAttachmentsChanged,
  onError,
}: {
  owner: AttachmentOwnerRef;
  attachments: readonly Attachment[];
  onAttachmentsChanged: () => void;
  onError: (message: string) => void;
}): DescriptionFiles {
  const editorRef = useRef<Editor | null>(null);
  const openInPanel = useOpenAttachmentInPanel();
  const [previewing, setPreviewing] = useState<Attachment | null>(null);

  const onUploadFile: UploadFile = async (file) => {
    const result = await uploadAttachment(file, owner);
    onAttachmentsChanged();
    return result;
  };

  const onOpenAttachment = (attachmentId: string) => {
    const attachment = attachments.find((entry) => entry.id === attachmentId);
    if (attachment && canPreviewAttachment(attachment)) {
      if (!openInPanel(attachment)) setPreviewing(attachment);
      return;
    }
    downloadAttachment(attachmentId, attachment?.fileName);
  };

  const pickFiles = (files: File[]) => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || files.length === 0) return;
    void insertFilesIntoEditor(editor, files, {
      upload: onUploadFile,
      onError,
    });
  };

  return {
    editorProps: {
      onUploadFile,
      onUploadError: onError,
      onOpenAttachment,
      onEditorReady: (editor) => {
        editorRef.current = editor;
      },
    },
    pickFiles,
    preview: previewing ? (
      <AttachmentPreview
        attachment={previewing}
        onClose={() => setPreviewing(null)}
      />
    ) : null,
  };
}
