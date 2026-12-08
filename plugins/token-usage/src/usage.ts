import { z } from "zod";
import type { ThreadUsage, TurnUsage, Usage } from "./contract.js";

const breakdownSchema = z.object({
  totalTokens: z.number().nonnegative(),
  inputTokens: z.number().nonnegative(),
  cachedInputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  reasoningOutputTokens: z.number().nonnegative(),
});

export const tokenUsageEventDataSchema = z.object({
  tokenUsage: z.object({
    total: breakdownSchema,
    last: breakdownSchema,
    modelContextWindow: z.number().nonnegative().nullable(),
  }),
});

export const EMPTY_USAGE: Usage = {
  input: 0,
  output: 0,
  cached: 0,
  reasoning: 0,
};

export interface UsageSample {
  seq: number;
  turnId: string;
  at: number;
  total: Usage;
  last: Usage;
  contextWindow: number | null;
}

export function normalizeBreakdown(
  breakdown: z.infer<typeof breakdownSchema>,
): Usage {
  const output = Math.round(breakdown.outputTokens);
  const accounted = Math.round(breakdown.totalTokens);
  const input =
    accounted > output
      ? accounted - output
      : Math.round(breakdown.inputTokens + breakdown.cachedInputTokens);
  return {
    input,
    output,
    cached: Math.min(Math.round(breakdown.cachedInputTokens), input),
    reasoning: Math.min(Math.round(breakdown.reasoningOutputTokens), output),
  };
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cached: a.cached + b.cached,
    reasoning: a.reasoning + b.reasoning,
  };
}

function subtractUsage(a: Usage, b: Usage): Usage | null {
  const result = {
    input: a.input - b.input,
    output: a.output - b.output,
    cached: a.cached - b.cached,
    reasoning: a.reasoning - b.reasoning,
  };
  const negative = Object.values(result).some((value) => value < 0);
  return negative ? null : result;
}

function clampedGap(reported: Usage, recorded: Usage): Usage {
  return {
    input: Math.max(0, reported.input - recorded.input),
    output: Math.max(0, reported.output - recorded.output),
    cached: Math.max(0, reported.cached - recorded.cached),
    reasoning: Math.max(0, reported.reasoning - recorded.reasoning),
  };
}

export function isEmptyUsage(usage: Usage): boolean {
  return usage.input + usage.output + usage.cached + usage.reasoning === 0;
}

export function totalTokens(usage: Usage): number {
  return usage.input + usage.output;
}

function latestSamplePerTurn(samples: readonly UsageSample[]): UsageSample[] {
  const byTurn = new Map<string, UsageSample>();
  for (const sample of samples) {
    const existing = byTurn.get(sample.turnId);
    if (existing === undefined || sample.seq > existing.seq) {
      byTurn.set(sample.turnId, sample);
    }
  }
  return [...byTurn.values()].sort((a, b) => a.seq - b.seq);
}

export function computeThreadUsage(
  threadId: string,
  samples: readonly UsageSample[],
): ThreadUsage {
  const ordered = latestSamplePerTurn(samples);
  const turns: TurnUsage[] = [];
  let previous: Usage | null = null;
  let recorded = EMPTY_USAGE;
  for (const sample of ordered) {
    const delta: Usage | null =
      previous === null ? null : subtractUsage(sample.total, previous);
    const usage = delta ?? sample.last;
    turns.push({
      turnId: sample.turnId,
      seq: sample.seq,
      at: sample.at,
      usage,
      contextWindow: sample.contextWindow,
    });
    recorded = addUsage(recorded, usage);
    previous = sample.total;
  }
  const reported = ordered.at(-1)?.total ?? EMPTY_USAGE;
  const gap = clampedGap(reported, recorded);
  return {
    threadId,
    turns,
    earlier: isEmptyUsage(gap) ? null : gap,
    total: addUsage(recorded, gap),
  };
}

export function turnContaining(
  turns: readonly TurnUsage[],
  seq: number,
): { turn: TurnUsage; number: number } | null {
  const index = turns.findIndex((turn) => turn.seq >= seq);
  const turn = turns[index];
  return turn === undefined ? null : { turn, number: index + 1 };
}
