import {
  readBrowserHistories,
  type BrowserHistoryEntry,
} from "./host-storage.js";

export const RECENT_LINK_LIMIT = 8;

export type RecentLink = BrowserHistoryEntry;

export function readRecentLinks(
  storage: Storage,
  limit: number = RECENT_LINK_LIMIT,
): RecentLink[] {
  const byUrl = new Map<string, RecentLink>();
  for (const history of readBrowserHistories(storage)) {
    for (const entry of history) {
      const existing = byUrl.get(entry.url);
      if (existing === undefined || entry.visitedAt > existing.visitedAt) {
        byUrl.set(entry.url, {
          ...entry,
          title: entry.title ?? existing?.title ?? null,
        });
      } else if (existing.title === null && entry.title !== null) {
        byUrl.set(entry.url, { ...existing, title: entry.title });
      }
    }
  }
  return [...byUrl.values()]
    .sort((a, b) => b.visitedAt - a.visitedAt)
    .slice(0, limit);
}

export function linkHost(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export function formatVisitedAt(timestamp: number, now: number): string {
  const diff = now - timestamp;
  if (diff < MINUTE_MS) return "just now";
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)}m ago`;
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)}h ago`;
  const days = Math.floor(diff / DAY_MS);
  if (days === 1) return "Yesterday";
  if (diff < WEEK_MS) return `${days}d ago`;
  if (diff < 5 * WEEK_MS) return `${Math.floor(diff / WEEK_MS)}w ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
