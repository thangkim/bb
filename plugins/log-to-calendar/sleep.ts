import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ActivityPoint } from "./blocks.js";

export const SLEEP_FILE = join(
  homedir(),
  "Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents/log-to-calendar/sleep.csv",
);

const STAGES: ReadonlySet<string> = new Set([
  "Asleep",
  "Core",
  "Deep",
  "REM",
  "Awake",
]);

interface SleepSample {
  start: number;
  end: number;
}

export function parseSleepCsv(text: string): SleepSample[] {
  const seen = new Set<string>();
  const samples: SleepSample[] = [];
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (line === "" || seen.has(line)) continue;
    seen.add(line);
    const [startText, endText, stage] = line.split(",");
    if (startText === undefined || endText === undefined || stage === undefined) {
      continue;
    }
    if (!STAGES.has(stage.trim())) continue;
    const start = Date.parse(startText.trim());
    const end = Date.parse(endText.trim());
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;
    samples.push({ start, end });
  }
  return samples;
}

export function sleepPointsForDay(
  samples: readonly SleepSample[],
  day: { start: number; end: number },
): ActivityPoint[] {
  const points: ActivityPoint[] = [];
  for (const sample of samples) {
    if (sample.end <= day.start || sample.start >= day.end) continue;
    for (const at of [
      Math.max(sample.start, day.start),
      Math.min(sample.end, day.end),
    ]) {
      points.push({
        at,
        lane: "sleep",
        label: "Sleep",
        fixed: true,
        threadId: null,
      });
    }
  }
  return points;
}

export async function readSleepPoints(
  day: { start: number; end: number },
  warn: (message: string) => void,
  path: string = SLEEP_FILE,
): Promise<ActivityPoint[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      warn(
        `Sleep file is unreadable (${error instanceof Error ? error.message : String(error)}).`,
      );
    }
    return [];
  }
  return sleepPointsForDay(parseSleepCsv(text), day);
}
