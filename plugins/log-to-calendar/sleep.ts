import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { SLOT_MS, type ActivityPoint } from "./blocks.js";

export const SLEEP_FILE = join(
  homedir(),
  "Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents/log-to-calendar/sleep.csv",
);

const ASLEEP_STAGES: ReadonlySet<string> = new Set([
  "Asleep",
  "Core",
  "Deep",
  "REM",
]);

export const SLEEP_MERGE_MS = 60 * 60_000;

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
    if (!ASLEEP_STAGES.has(stage.trim())) continue;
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
  const inDay = samples
    .filter((sample) => sample.end > day.start && sample.start < day.end)
    .map((sample) => ({
      start: Math.max(sample.start, day.start),
      end: Math.min(sample.end, day.end),
    }))
    .sort((a, b) => a.start - b.start);
  const spans: SleepSample[] = [];
  for (const sample of inDay) {
    const last = spans[spans.length - 1];
    if (last !== undefined && sample.start - last.end <= SLEEP_MERGE_MS) {
      last.end = Math.max(last.end, sample.end);
    } else {
      spans.push({ ...sample });
    }
  }
  const points: ActivityPoint[] = [];
  for (const span of spans) {
    for (let at = span.start; at < span.end; at += SLOT_MS) {
      points.push(sleepPoint(at));
    }
    points.push(sleepPoint(span.end));
  }
  return points;
}

function sleepPoint(at: number): ActivityPoint {
  return { at, lane: "sleep", label: "Sleep", fixed: true, threadId: null };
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
