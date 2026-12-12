import type { Lane } from "./blocks.js";

export interface FixedClassification {
  lane: Lane;
  label: string;
}

interface HostRule {
  suffixes: readonly string[];
  lane: Lane;
  label: string;
}

const HOST_RULES: readonly HostRule[] = [
  {
    suffixes: ["instagram.com", "facebook.com", "fb.com", "messenger.com", "tiktok.com"],
    lane: "scrolling",
    label: "Scrolling",
  },
  { suffixes: ["slack.com"], lane: "other", label: "Slack" },
];

const APP_RULES: ReadonlyMap<string, FixedClassification> = new Map([
  ["com.tinyspeck.slackmacgap", { lane: "other", label: "Slack" }],
  ["notion.id", { lane: "other", label: "Notion" }],
  ["com.vng.zalo", { lane: "dance", label: "Dance chats" }],
  ["com.hnc.Discord", { lane: "dance", label: "Dance chats" }],
]);

export function classifyUrl(url: string): FixedClassification | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const rule of HOST_RULES) {
    for (const suffix of rule.suffixes) {
      if (host === suffix || host.endsWith(`.${suffix}`)) {
        return { lane: rule.lane, label: rule.label };
      }
    }
  }
  return null;
}

export function classifyApp(bundleId: string): FixedClassification | null {
  return APP_RULES.get(bundleId) ?? null;
}

const CHROMIUM_EPOCH_OFFSET_MS = 11_644_473_600_000;
export const MIN_VISIT_MS = 60_000;

export function chromiumTimeToUnixMs(visitTimeMicros: number): number {
  return Math.round(visitTimeMicros / 1000) - CHROMIUM_EPOCH_OFFSET_MS;
}

export function unixMsToChromiumTime(ms: number): number {
  return (ms + CHROMIUM_EPOCH_OFFSET_MS) * 1000;
}
