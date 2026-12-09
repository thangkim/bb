import type { Comment, Task } from "../db";
import { displayName } from "./display-name";

export function formatProjectTasks(tasks: readonly Task[]): string {
  if (tasks.length === 0) return "None.";
  return tasks
    .map(
      (task) =>
        `- [${task.status === "done" ? "x" : " "}] ${task.key} · ${task.title}`,
    )
    .join("\n");
}

export interface PromptAttachment {
  id: string;
  fileName: string;
  caption: string | null;
  heading: string | null;
  preview: string | null;
}

function referenceSuffix(attachment: PromptAttachment): string {
  if (attachment.caption === null) return "";
  const caption = attachment.caption ? ` · "${attachment.caption}"` : "";
  const where = attachment.heading
    ? `in description, under "${attachment.heading}"`
    : "in description";
  return `${caption} (${where})`;
}

export function formatAttachments(
  attachments: readonly PromptAttachment[],
): string {
  if (attachments.length === 0) return "None.";
  return attachments
    .map((attachment) =>
      [
        `- ${attachment.fileName}${referenceSuffix(attachment)} · ${attachment.id}`,
        ...(attachment.preview ? [`  First line: ${attachment.preview}`] : []),
        `  Fetch with: bb tomato attachment get ${attachment.id} --out <path>`,
      ].join("\n"),
    )
    .join("\n");
}

export function formatComments(comments: readonly Comment[]): string {
  if (comments.length === 0) return "None.";
  return comments
    .map(
      (comment) =>
        `### ${comment.authorName} · ${displayName(comment.kind)} · ${comment.createdAt}\n\n${comment.body}`,
    )
    .join("\n\n");
}
