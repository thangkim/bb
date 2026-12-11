import { useSyncExternalStore } from "react";
import { TASK_SORTS, type TaskSort } from "../../shared/pagination.js";

export const TASK_SORT_STORAGE_KEY = "bb-tomato:task-sort";
export const DEFAULT_TASK_SORT: TaskSort = "priority";

const SORT_SET = new Set<string>(TASK_SORTS);
const listeners = new Set<() => void>();
let unsaved: TaskSort | null = null;

export function parseTaskSort(raw: string | null): TaskSort {
  return raw !== null && SORT_SET.has(raw)
    ? (raw as TaskSort)
    : DEFAULT_TASK_SORT;
}

export function readTaskSort(): TaskSort {
  if (unsaved !== null) return unsaved;
  try {
    return parseTaskSort(window.localStorage.getItem(TASK_SORT_STORAGE_KEY));
  } catch {
    return DEFAULT_TASK_SORT;
  }
}

export function storeTaskSort(sort: TaskSort): void {
  try {
    window.localStorage.setItem(TASK_SORT_STORAGE_KEY, sort);
    unsaved = null;
  } catch {
    unsaved = sort;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== TASK_SORT_STORAGE_KEY && event.key !== null) return;
    unsaved = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useTaskSort(): readonly [TaskSort, (sort: TaskSort) => void] {
  const sort = useSyncExternalStore(
    subscribe,
    readTaskSort,
    () => DEFAULT_TASK_SORT,
  );
  return [sort, storeTaskSort] as const;
}
