import { describe, expect, it } from "vitest";
import {
  SLOT_MS,
  buildBlocks,
  priorityFor,
  roundToSlot,
  type ActivityPoint,
  type Lane,
  type PriorityRule,
} from "./blocks.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const BASE = Date.UTC(2026, 11, 12, 0, 0, 0);
const at = (hours: number, minutes: number) => BASE + hours * HOUR + minutes * MIN;
const point = (
  time: number,
  label: string,
  lane: Lane = "other",
  fixed = false,
): ActivityPoint => ({ at: time, lane, label, fixed, threadId: fixed ? null : label });

const rules: PriorityRule[] = [
  { match: "interaction pattern", priority: "P1" },
  { match: "qa skill", priority: "P2" },
];

describe("roundToSlot", () => {
  it("rounds 4 minutes down and 8 minutes up", () => {
    expect(roundToSlot(at(16, 4))).toBe(at(16, 0));
    expect(roundToSlot(at(16, 8))).toBe(at(16, 15));
  });
});

describe("priorityFor", () => {
  it("uses the highest matching priority and defaults to other", () => {
    expect(priorityFor("Fix interaction pattern for QA skill", rules)).toBe("P1");
    expect(priorityFor("Slack replies", rules)).toBe("other");
  });
});

describe("buildBlocks", () => {
  it("gives a one-point block the minimum 15 minute length", () => {
    const [block] = buildBlocks([point(at(16, 4), "bb")]);
    expect(block?.start).toBe(at(16, 0));
    expect(block?.end).toBe(at(16, 0) + SLOT_MS);
  });

  it("joins parallel topics of one lane into one block", () => {
    const blocks = buildBlocks([
      point(at(10, 0), "Slack thread"),
      point(at(10, 10), "bb tomato"),
      point(at(10, 20), "Slack thread"),
      point(at(10, 30), "bb tomato"),
    ]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.topics).toEqual(["Slack thread", "bb tomato"]);
    expect(blocks[0]?.start).toBe(at(10, 0));
    expect(blocks[0]?.end).toBe(at(10, 30));
  });

  it("splits a block when the gap is more than 15 minutes", () => {
    expect(
      buildBlocks([point(at(10, 0), "bb"), point(at(10, 16), "bb")]),
    ).toHaveLength(2);
  });

  it("keeps a block together when the gap is exactly 15 minutes", () => {
    expect(
      buildBlocks([point(at(10, 0), "bb"), point(at(10, 15), "bb")]),
    ).toHaveLength(1);
  });

  it("makes separate events for different lanes in the same time", () => {
    const blocks = buildBlocks([
      point(at(14, 0), "Fix interaction pattern", "P1"),
      point(at(14, 15), "Fix interaction pattern", "P1"),
      point(at(14, 5), "Scrolling", "scrolling", true),
      point(at(14, 20), "Scrolling", "scrolling", true),
    ]);
    expect(blocks.map((block) => block.lane)).toEqual(["P1", "scrolling"]);
    expect(blocks[1]?.labels).toEqual(["Scrolling"]);
    expect(blocks[1]?.topics).toEqual([]);
  });

  it("keeps Tomato topics apart from plain topics", () => {
    const blocks = buildBlocks([
      { ...point(0, "Copy/send on", "P2"), tomatoProject: "Agentation" },
      point(60_000, "Plain thread", "P2"),
    ]);
    expect(blocks[0]?.tomatoTopics).toEqual([
      { project: "Agentation", topic: "Copy/send on" },
    ]);
    expect(blocks[0]?.topics).toEqual(["Plain thread"]);
  });
});
