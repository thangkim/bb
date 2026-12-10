import { useMemo } from "react";
import { useProjects, useTasksQuery } from "../shell/data.js";
import {
  parseQuickTask,
  type QuickParseLabel,
  type QuickParseProject,
  type QuickParseResult,
} from "./parse.js";

const NO_PROJECTS: readonly QuickParseProject[] = [];
const NO_LABELS: readonly QuickParseLabel[] = [];

export interface QuickParse {
  result: QuickParseResult;
  projects: readonly QuickParseProject[];
  labels: readonly QuickParseLabel[];
  today: Date;
  effectiveProjectId: string;
}

export function useQuickParse(input: string, projectId: string): QuickParse {
  const projects = useProjects().data ?? NO_PROJECTS;
  const today = useMemo(() => new Date(), [input]);
  const projectOnly = useMemo(
    () => parseQuickTask(input, { projects, labels: NO_LABELS, today }),
    [input, projects, today],
  );
  const effectiveProjectId = projectOnly.projectId ?? projectId;
  const labelsQuery = useTasksQuery(
    async (rpc) =>
      (await rpc.call("listLabels", { projectId: effectiveProjectId })).labels,
    ["projects:changed"],
    [effectiveProjectId],
  );
  const labels = labelsQuery.data ?? NO_LABELS;
  const result = useMemo(
    () => parseQuickTask(input, { projects, labels, today }),
    [input, projects, labels, today],
  );
  return { result, projects, labels, today, effectiveProjectId };
}
