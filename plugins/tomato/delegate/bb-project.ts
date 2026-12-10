export const PERSONAL_BB_PROJECT_ID = "proj_personal";

export function resolveBbProjectId(project: {
  linkedBbProjectId: string | null;
}): string {
  return project.linkedBbProjectId ?? PERSONAL_BB_PROJECT_ID;
}
