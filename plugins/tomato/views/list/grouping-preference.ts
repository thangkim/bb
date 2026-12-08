export type ListGrouping = "projects" | "threads";

export const LIST_GROUPING_STORAGE_KEY = "bb-tomato:list-grouping";

export function loadListGrouping(): ListGrouping {
  try {
    const stored = window.localStorage.getItem(LIST_GROUPING_STORAGE_KEY);
    return stored === "threads" ? "threads" : "projects";
  } catch {
    return "projects";
  }
}

export function storeListGrouping(grouping: ListGrouping): void {
  try {
    window.localStorage.setItem(LIST_GROUPING_STORAGE_KEY, grouping);
  } catch {}
}
