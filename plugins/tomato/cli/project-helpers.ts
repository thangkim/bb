import {
  tasksRpcContract,
  type Folder,
  type Project,
  type SidebarProjectSummary,
} from "../shared/contract";
import { table } from "./format";
import { allocatePrefix } from "./prefix";
import { type TasksDomain, CliError } from "./common";

export const DEFAULT_PROJECT_COLOR = "blue";

export function normalizePrefix(value: string): string {
  return value.trim().toUpperCase();
}

export function derivePrefix(
  name: string,
  projects: readonly Project[],
): string {
  let base = name.toUpperCase().replace(/[^A-Z0-9]/gu, "");
  if (!base || !/^[A-Z]/u.test(base)) base = `P${base}`;
  base = base.slice(0, 10);
  const prefix = allocatePrefix(
    base,
    new Set(projects.map((project) => project.prefix)),
  );
  if (prefix === null) {
    throw new CliError(`could not derive a unique prefix from ${name}`);
  }
  return prefix;
}

export async function projectSummaries(
  domain: TasksDomain,
): Promise<Map<string, SidebarProjectSummary>> {
  const { projects } = tasksRpcContract.sidebarSummary.output.parse(
    await domain.sidebarSummary(
      tasksRpcContract.sidebarSummary.input.parse(null),
    ),
  );
  return new Map(projects.map((summary) => [summary.projectId, summary]));
}

export function projectProgress(
  summary: SidebarProjectSummary | undefined,
): string {
  if (!summary || summary.taskCount === 0) return "0/0";
  const percent = Math.round((summary.doneTaskCount / summary.taskCount) * 100);
  return `${summary.doneTaskCount}/${summary.taskCount} (${percent}%)`;
}

export function projectTable(
  projects: readonly Project[],
  folders: readonly Folder[],
  summaries: ReadonlyMap<string, SidebarProjectSummary>,
) {
  const folderNames = new Map(
    folders.map((folder) => [folder.id, folder.name]),
  );
  return table(
    [
      "PREFIX",
      "NAME",
      "STATUS",
      "PRIORITY",
      "DUE",
      "PROGRESS",
      "FOLDER",
      "BB PROJECT",
      "ID",
    ],
    projects.map((project) => [
      project.prefix,
      project.name,
      project.status,
      project.priority,
      project.dueDate ?? "-",
      projectProgress(summaries.get(project.id)),
      project.folderId
        ? (folderNames.get(project.folderId) ?? project.folderId)
        : "-",
      project.linkedBbProjectId ?? "-",
      project.id,
    ]),
    "No projects.",
  );
}
