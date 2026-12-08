export const BROWSER_HISTORY_KEY = /^bb\.thread\.browserHistory-.+-1$/;

export interface BrowserHistoryEntry {
  url: string;
  title: string | null;
  visitedAt: number;
}

function parseEntry(value: unknown): BrowserHistoryEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const { url, title, visitedAt } = value as Record<string, unknown>;
  if (typeof url !== "string" || url.length === 0) return null;
  if (typeof visitedAt !== "number" || !Number.isFinite(visitedAt)) return null;
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  return {
    url,
    title: trimmedTitle.length > 0 ? trimmedTitle : null,
    visitedAt,
  };
}

export function parseBrowserHistory(raw: string | null): BrowserHistoryEntry[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((value) => parseEntry(value) ?? []);
  } catch {
    return [];
  }
}

export function readBrowserHistories(
  storage: Storage,
): BrowserHistoryEntry[][] {
  const histories: BrowserHistoryEntry[][] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key === null || !BROWSER_HISTORY_KEY.test(key)) continue;
    histories.push(parseBrowserHistory(storage.getItem(key)));
  }
  return histories;
}
