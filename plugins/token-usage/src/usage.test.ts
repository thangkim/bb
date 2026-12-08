import { describe, expect, it } from "vitest";
import type { TurnUsage, Usage } from "./contract.js";
import {
  computeThreadUsage,
  normalizeBreakdown,
  tokenUsageEventDataSchema,
  turnContaining,
  type UsageSample,
} from "./usage.js";

function usage(input: number, output: number, cached = 0): Usage {
  return { input, output, cached, reasoning: 0 };
}

function sample(
  seq: number,
  turnId: string,
  total: Usage,
  last: Usage,
): UsageSample {
  return { seq, turnId, at: seq * 1000, total, last, contextWindow: null };
}

describe("normalizeBreakdown", () => {
  it("counts Claude cache reads as input", () => {
    expect(
      normalizeBreakdown({
        totalTokens: 1_200,
        inputTokens: 100,
        cachedInputTokens: 1_000,
        outputTokens: 100,
        reasoningOutputTokens: 0,
      }),
    ).toEqual({ input: 1_100, output: 100, cached: 1_000, reasoning: 0 });
  });

  it("keeps Codex input that already includes cached tokens", () => {
    expect(
      normalizeBreakdown({
        totalTokens: 1_100,
        inputTokens: 1_000,
        cachedInputTokens: 800,
        outputTokens: 100,
        reasoningOutputTokens: 40,
      }),
    ).toEqual({ input: 1_000, output: 100, cached: 800, reasoning: 40 });
  });

  it("falls back to input plus cached when totalTokens is missing", () => {
    expect(
      normalizeBreakdown({
        totalTokens: 0,
        inputTokens: 50,
        cachedInputTokens: 10,
        outputTokens: 5,
        reasoningOutputTokens: 0,
      }),
    ).toEqual({ input: 60, output: 5, cached: 10, reasoning: 0 });
  });
});

describe("computeThreadUsage", () => {
  it("returns an empty thread when nothing was recorded", () => {
    const result = computeThreadUsage("thr_1", []);
    expect(result.turns).toEqual([]);
    expect(result.earlier).toBeNull();
    expect(result.total).toEqual(usage(0, 0));
  });

  it("uses the last-turn figures for the first recorded turn", () => {
    const result = computeThreadUsage("thr_1", [
      sample(1, "t1", usage(300, 40), usage(300, 40)),
    ]);
    expect(result.turns.map((turn) => turn.usage)).toEqual([usage(300, 40)]);
    expect(result.earlier).toBeNull();
    expect(result.total).toEqual(usage(300, 40));
  });

  it("derives later turns from the delta of the cumulative total", () => {
    const result = computeThreadUsage("thr_1", [
      sample(1, "t1", usage(300, 40), usage(300, 40)),
      sample(2, "t2", usage(900, 100), usage(600, 60)),
      sample(3, "t3", usage(1_500, 130), usage(600, 30)),
    ]);
    expect(result.turns.map((turn) => turn.usage)).toEqual([
      usage(300, 40),
      usage(600, 60),
      usage(600, 30),
    ]);
    expect(result.total).toEqual(usage(1_500, 130));
  });

  it("reports usage from before recording started as earlier", () => {
    const result = computeThreadUsage("thr_1", [
      sample(5, "t5", usage(5_000, 500), usage(400, 50)),
      sample(6, "t6", usage(5_700, 580), usage(700, 80)),
    ]);
    expect(result.turns.map((turn) => turn.usage)).toEqual([
      usage(400, 50),
      usage(700, 80),
    ]);
    expect(result.earlier).toEqual(usage(4_600, 450));
    expect(result.total).toEqual(usage(5_700, 580));
  });

  it("falls back to the last-turn figures when the cumulative total resets", () => {
    const result = computeThreadUsage("thr_1", [
      sample(1, "t1", usage(1_000, 100), usage(1_000, 100)),
      sample(2, "t2", usage(200, 20), usage(200, 20)),
    ]);
    expect(result.turns.map((turn) => turn.usage)).toEqual([
      usage(1_000, 100),
      usage(200, 20),
    ]);
    expect(result.earlier).toBeNull();
    expect(result.total).toEqual(usage(1_200, 120));
  });

  it("keeps only the newest sample of a turn", () => {
    const result = computeThreadUsage("thr_1", [
      sample(1, "t1", usage(100, 10), usage(100, 10)),
      sample(2, "t1", usage(150, 20), usage(150, 20)),
    ]);
    expect(result.turns).toHaveLength(1);
    expect(result.turns[0]?.usage).toEqual(usage(150, 20));
  });

  it("orders turns by sequence regardless of input order", () => {
    const result = computeThreadUsage("thr_1", [
      sample(2, "t2", usage(900, 100), usage(600, 60)),
      sample(1, "t1", usage(300, 40), usage(300, 40)),
    ]);
    expect(result.turns.map((turn) => turn.turnId)).toEqual(["t1", "t2"]);
  });
});

describe("tokenUsageEventDataSchema", () => {
  it("accepts stored event data and ignores unrelated fields", () => {
    const breakdown = {
      totalTokens: 10,
      inputTokens: 6,
      cachedInputTokens: 0,
      outputTokens: 4,
      reasoningOutputTokens: 0,
      cacheReadInputTokens: 2,
    };
    const parsed = tokenUsageEventDataSchema.safeParse({
      providerThreadId: "p1",
      tokenUsage: {
        total: breakdown,
        last: breakdown,
        modelContextWindow: null,
      },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects negative counts", () => {
    const breakdown = {
      totalTokens: -1,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
    };
    expect(
      tokenUsageEventDataSchema.safeParse({
        tokenUsage: {
          total: breakdown,
          last: breakdown,
          modelContextWindow: null,
        },
      }).success,
    ).toBe(false);
  });
});

describe("turnContaining", () => {
  const turn = (seq: number): TurnUsage => ({
    turnId: `turn-${seq}`,
    seq,
    at: seq,
    usage: { input: 1, output: 1, cached: 0, reasoning: 0 },
    contextWindow: null,
  });
  const turns = [turn(10), turn(20)];

  it("picks the first turn that ends at or after the message", () => {
    expect(turnContaining(turns, 5)?.number).toBe(1);
    expect(turnContaining(turns, 10)?.number).toBe(1);
    expect(turnContaining(turns, 11)?.number).toBe(2);
  });

  it("returns null for a message after the last recorded turn", () => {
    expect(turnContaining(turns, 21)).toBeNull();
    expect(turnContaining([], 1)).toBeNull();
  });
});
