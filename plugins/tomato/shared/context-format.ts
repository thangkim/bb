import type { Attachment, Comment, Task } from "../db";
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

export function formatAttachments(
  attachments: readonly Pick<Attachment, "id" | "fileName">[],
): string {
  if (attachments.length === 0) return "None.";
  return attachments
    .map(
      (attachment) =>
        `- ${attachment.fileName} · ${attachment.id}\n` +
        `  Fetch with: bb tomato attachment get ${attachment.id} --out <path>`,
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
