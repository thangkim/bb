import { createHash } from "node:crypto";
import { z } from "zod";
import { type TaskSort } from "../shared/pagination.js";
import type { ListTasksFilters } from "./types";

const taskCursorSchema = z
  .object({
    version: z.literal(1),
    revision: z.number().int().nonnegative(),
    query: z.string().length(43),
    sort: z.enum(["manual", "priority", "due"]),
    key: z
      .object({
        priority: z.number().int().min(0).max(5),
        dueNull: z.number().int().min(0).max(1),
        dueDate: z.string(),
        projectId: z.string(),
        status: z.string(),
        position: z.number().finite(),
        id: z.string(),
      })
      .strict(),
  })
  .strict();

type TaskCursor = z.infer<typeof taskCursorSchema>;

export class TasksPageCursorError extends Error {
  constructor(
    readonly code: "invalid_cursor" | "cursor_query_mismatch" | "stale_cursor",
    message: string,
  ) {
    super(message);
    this.name = "TasksPageCursorError";
  }
}

export function normalizedFilterValues(values: readonly string[] | undefined) {
  return values === undefined ? null : [...new Set(values)].sort();
}

export function taskQueryFingerprint(
  filters: ListTasksFilters,
  sort: TaskSort,
): string {
  const normalized = JSON.stringify({
    projectId: filters.projectId ?? null,
    statuses: normalizedFilterValues(filters.statuses),
    priorities: normalizedFilterValues(filters.priorities),
    labelIds: normalizedFilterValues(filters.labelIds),
    activeOnly: filters.activeOnly === true,
    search: filters.search?.trim() || null,
    sort,
  });
  return createHash("sha256").update(normalized).digest("base64url");
}

export function decodeTaskCursor(value: string): TaskCursor {
  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(decoded);
    const result = taskCursorSchema.safeParse(parsed);
    if (result.success) return result.data;
  } catch {}
  throw new TasksPageCursorError(
    "invalid_cursor",
    "invalid task-list cursor; start again without --cursor",
  );
}

export function encodeTaskCursor(cursor: TaskCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

let lastUlidMs = -1;
let lastUlidRandom = 0n;
