import type { ThreadUsage, Usage } from "./contract.js";
import { totalTokens } from "./usage.js";

export const exact = (value: number) => value.toLocaleString("en-US");

export function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${Math.round(value / 1_000)}k`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function formatUsage(usage: Usage): string {
  const cached =
    usage.cached > 0 ? ` (${formatCount(usage.cached)} cached)` : "";
  return `in ${formatCount(usage.input)}${cached} · out ${formatCount(usage.output)} · total ${formatCount(totalTokens(usage))}`;
}

export function formatThreadUsage(view: ThreadUsage): string {
  if (view.turns.length === 0 && view.earlier === null) {
    return "No token usage recorded for this thread yet";
  }
  const lines = view.turns.map(
    (turn, index) =>
      `#${index + 1}  ${new Date(turn.at).toISOString()}  ${formatUsage(turn.usage)}`,
  );
  if (view.earlier !== null) {
    lines.unshift(`earlier (before recording)  ${formatUsage(view.earlier)}`);
  }
  lines.push(`Thread total  ${formatUsage(view.total)}`);
  return lines.join("\n");
}
