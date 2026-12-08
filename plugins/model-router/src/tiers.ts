import { z } from "zod";

export const TIERS = [
  "quick",
  "standard",
  "deep",
  "orchestrator",
  "review",
] as const;
export type Tier = (typeof TIERS)[number];
export const tierSchema = z.enum(TIERS);

export const TIER_DESCRIPTIONS: Record<Tier, string> = {
  quick: "Mechanical, fully specified edits: tokens, copy, renames, one-file tweaks",
  standard: "Normal features and bug fixes with a clear scope",
  deep: "Debugging, cross-package changes, architecture, plan mode",
  orchestrator: "Projects and epics that break into many tasks",
  review: "Independent second opinion on another thread's diff",
};

export const tierEntrySchema = z
  .object({
    providerId: z.string().min(1).max(128),
    model: z.string().min(1).max(256),
    reasoningLevel: z.string().min(1).max(32),
  })
  .strict();
export type TierEntry = z.infer<typeof tierEntrySchema>;

export const tierTableSchema = z
  .object({
    quick: z.array(tierEntrySchema).max(16),
    standard: z.array(tierEntrySchema).max(16),
    deep: z.array(tierEntrySchema).max(16),
    orchestrator: z.array(tierEntrySchema).max(16),
    review: z.array(tierEntrySchema).max(16),
  })
  .strict();
export type TierTable = z.infer<typeof tierTableSchema>;

export const DEFAULT_TIER_TABLE: TierTable = {
  quick: [
    {
      providerId: "claude-code",
      model: "claude-haiku-5-5",
      reasoningLevel: "low",
    },
    { providerId: "codex", model: "gpt-5.6-luna", reasoningLevel: "low" },
  ],
  standard: [
    {
      providerId: "claude-code",
      model: "claude-sonnet-5-5",
      reasoningLevel: "medium",
    },
    { providerId: "codex", model: "gpt-6-luna", reasoningLevel: "medium" },
  ],
  deep: [
    {
      providerId: "claude-code",
      model: "claude-opus-5-5",
      reasoningLevel: "high",
    },
    { providerId: "codex", model: "gpt-5.6-terra", reasoningLevel: "high" },
  ],
  orchestrator: [
    {
      providerId: "claude-code",
      model: "claude-opus-5-5",
      reasoningLevel: "high",
    },
    { providerId: "codex", model: "gpt-5.6-terra", reasoningLevel: "high" },
  ],
  review: [
    { providerId: "codex", model: "gpt-6-luna", reasoningLevel: "high" },
    {
      providerId: "claude-code",
      model: "claude-opus-5-5",
      reasoningLevel: "high",
    },
  ],
};

export const TIER_FALLBACK_ORDER: Record<Tier, readonly Tier[]> = {
  quick: ["quick", "standard", "deep", "orchestrator"],
  standard: ["standard", "deep", "orchestrator", "quick"],
  deep: ["deep", "orchestrator", "standard", "quick"],
  orchestrator: ["orchestrator", "deep", "standard", "quick"],
  review: ["review", "deep", "orchestrator", "standard", "quick"],
};

export const ESCALATION: Record<Tier, Tier | null> = {
  quick: "standard",
  standard: "deep",
  deep: null,
  orchestrator: null,
  review: null,
};

export function modelKey(providerId: string, model: string): string {
  return `${providerId}/${model}`;
}

export function parseModelKey(
  key: string,
): { providerId: string; model: string } | null {
  const slash = key.indexOf("/");
  if (slash <= 0 || slash === key.length - 1) return null;
  return { providerId: key.slice(0, slash), model: key.slice(slash + 1) };
}

export function parseTierEntry(raw: string): TierEntry | null {
  const [key, reasoningLevel, ...rest] = raw.trim().split(":");
  if (rest.length > 0 || key === undefined || reasoningLevel === undefined)
    return null;
  const parsed = parseModelKey(key);
  if (parsed === null || reasoningLevel === "") return null;
  return { ...parsed, reasoningLevel };
}

export function formatTierEntry(entry: TierEntry): string {
  return `${modelKey(entry.providerId, entry.model)}:${entry.reasoningLevel}`;
}
