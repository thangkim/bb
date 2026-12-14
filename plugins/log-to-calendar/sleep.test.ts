import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildBlocks } from "./blocks.js";
import { parseSleepCsv, readSleepPoints, sleepPointsForDay } from "./sleep.js";

const CSV = [
  "2026-12-13T21:17:53+07:00,2026-12-13T22:20:57+07:00,Asleep",
  "2026-12-14T01:11:44+07:00,2026-12-14T01:12:14+07:00,Deep",
  "2026-12-14T01:12:14+07:00,2026-12-14T06:22:38+07:00,Core",
  "2026-12-14T06:22:38+07:00,2026-12-14T06:47:40+07:00,Awake",
  "2026-12-14T06:47:40+07:00,2026-12-14T09:04:50+07:00,Core",
  "2026-12-14T06:47:40+07:00,2026-12-14T09:04:50+07:00,Core",
  "2026-12-14T09:00:00+07:00,2026-12-14T10:00:00+07:00,In Bed",
  "broken line",
  "2026-12-14,2026-12-14,Core",
].join("\n");

const day = (iso: string) => {
  const start = Date.parse(`${iso}T00:00:00+07:00`);
  return { start, end: start + 24 * 3_600_000 };
};

describe("parseSleepCsv", () => {
  it("drops repeats, broken lines, date-only lines, Awake and In Bed", () => {
    expect(parseSleepCsv(CSV)).toHaveLength(4);
  });
});

describe("sleepPointsForDay", () => {
  it("makes one night event that spans a long Awake stretch", () => {
    const points = sleepPointsForDay(parseSleepCsv(CSV), day("2026-12-14"));
    const blocks = buildBlocks(points);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.lane).toBe("sleep");
    expect(blocks[0]?.labels).toEqual(["Sleep"]);
    expect(blocks[0]?.start).toBe(Date.parse("2026-12-14T01:15:00+07:00"));
    expect(blocks[0]?.end).toBe(Date.parse("2026-12-14T09:00:00+07:00"));
  });

  it("keeps two sleeps more than 1 hour apart as two events", () => {
    const samples = parseSleepCsv(
      [
        "2026-12-14T01:00:00+07:00,2026-12-14T07:00:00+07:00,Core",
        "2026-12-14T14:00:00+07:00,2026-12-14T14:45:00+07:00,Core",
      ].join("\n"),
    );
    const blocks = buildBlocks(sleepPointsForDay(samples, day("2026-12-14")));
    expect(blocks).toHaveLength(2);
  });

  it("keeps the evening sample on its own day", () => {
    const blocks = buildBlocks(
      sleepPointsForDay(parseSleepCsv(CSV), day("2026-12-13")),
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.start).toBe(Date.parse("2026-12-13T21:15:00+07:00"));
    expect(blocks[0]?.end).toBe(Date.parse("2026-12-13T22:15:00+07:00"));
  });

  it("clamps a sample that crosses midnight to the day", () => {
    const samples = parseSleepCsv(
      "2026-12-13T23:00:00+07:00,2026-12-14T07:00:00+07:00,Core",
    );
    const blocks = buildBlocks(sleepPointsForDay(samples, day("2026-12-14")));
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.start).toBe(Date.parse("2026-12-14T00:00:00+07:00"));
    expect(blocks[0]?.end).toBe(Date.parse("2026-12-14T07:00:00+07:00"));
  });
});

describe("readSleepPoints", () => {
  it("returns nothing and stays quiet when the file is missing", async () => {
    const warnings: string[] = [];
    const points = await readSleepPoints(
      day("2026-12-14"),
      (message) => warnings.push(message),
      join(tmpdir(), "log-to-calendar-no-such-file.csv"),
    );
    expect(points).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("reads points from a file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sleep-test-"));
    try {
      const path = join(dir, "sleep.csv");
      await writeFile(path, CSV);
      const points = await readSleepPoints(day("2026-12-14"), () => undefined, path);
      expect(points.length).toBeGreaterThan(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
