const LIMIT = 200;

export interface ProvisionalTask {
  taskId: string;
  title: string;
  offered: boolean;
}

const entries = new Map<string, ProvisionalTask>();

export function setProvisional(threadId: string, entry: ProvisionalTask): void {
  entries.set(threadId, entry);
  while (entries.size > LIMIT) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

export function getProvisional(threadId: string): ProvisionalTask | undefined {
  return entries.get(threadId);
}

export function clearProvisional(threadId: string): void {
  entries.delete(threadId);
}
