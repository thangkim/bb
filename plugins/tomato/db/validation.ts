import {
  ISO_DATE_PATTERN,
  PROJECT_PREFIX_PATTERN,
} from "../shared/contract.js";
import type {
  Attachment,
  Preset,
  PresetEnvironmentKind,
  Project,
} from "./types";

export function requireNonEmpty(value: string, field: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${field} must not be empty`);
  return trimmed;
}

export function validatePrefix(prefix: string): string {
  if (!PROJECT_PREFIX_PATTERN.test(prefix)) {
    throw new Error(
      "Project prefix must be uppercase alphanumeric, start with a letter, and contain at most 10 characters",
    );
  }
  return prefix;
}

export function validateDueDate(dueDate: string | null): string | null {
  if (dueDate === null) return null;
  if (!ISO_DATE_PATTERN.test(dueDate)) {
    throw new Error("dueDate must be an ISO date in YYYY-MM-DD format");
  }
  const parsed = new Date(`${dueDate}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== dueDate
  ) {
    throw new Error("dueDate must be a valid calendar date");
  }
  return dueDate;
}

export function validateLinkedBbProjectId(id: string | null): string | null {
  if (id !== null && !id.startsWith("proj_")) {
    throw new Error("linkedBbProjectId must be a bb proj_* id");
  }
  return id;
}

export function validateThreadId(id: string): string;
export function validateThreadId(id: null): null;
export function validateThreadId(id: string | null): string | null;
export function validateThreadId(id: string | null): string | null {
  if (id !== null && !id.startsWith("thr_")) {
    throw new Error("threadId must be a bb thr_* id");
  }
  return id;
}

export function validateBlobPath(blobPath: string): string {
  const path = requireNonEmpty(blobPath, "Attachment blobPath");
  const segments = path.split(/[\\/]/);
  if (
    path.startsWith("/") ||
    path.startsWith("\\") ||
    /^[A-Za-z]:[\\/]/.test(path) ||
    segments.includes("..")
  ) {
    throw new Error(
      "Attachment blobPath must be relative to the plugin data directory",
    );
  }
  return path;
}

export function validatePresetEnvironment(input: {
  environmentKind: PresetEnvironmentKind;
  baseBranch: string | null;
  machineId: string | null;
}): {
  environmentKind: PresetEnvironmentKind;
  baseBranch: string | null;
  machineId: string | null;
} {
  const baseBranch =
    input.baseBranch === null
      ? null
      : requireNonEmpty(input.baseBranch, "Preset baseBranch");
  const machineId =
    input.machineId === null
      ? null
      : requireNonEmpty(input.machineId, "Preset machineId");
  if (
    input.environmentKind === "project-default" &&
    (baseBranch !== null || machineId !== null)
  ) {
    throw new Error(
      "Preset baseBranch and machineId require environmentKind new-worktree",
    );
  }
  return { environmentKind: input.environmentKind, baseBranch, machineId };
}

export function escapeLike(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
}
