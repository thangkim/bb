import { execFile } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { ActivityPoint } from "./blocks.js";
import {
  MIN_VISIT_MS,
  chromiumTimeToUnixMs,
  classifyUrl,
  unixMsToChromiumTime,
} from "./sources.js";

const run = promisify(execFile);

const BRAVE_HISTORY = join(
  homedir(),
  "Library/Application Support/BraveSoftware/Brave-Browser/Default/History",
);

const rowsSchema = z.array(
  z.object({
    visit_time: z.number(),
    visit_duration: z.number(),
    url: z.string(),
  }),
);

export async function readBravePoints(
  day: { start: number; end: number },
  historyPath: string = BRAVE_HISTORY,
): Promise<ActivityPoint[]> {
  const dir = await mkdtemp(join(tmpdir(), "log-to-calendar-"));
  try {
    const copy = join(dir, "History");
    await copyFile(historyPath, copy);
    const query = `select v.visit_time, v.visit_duration, u.url from visits v join urls u on u.id = v.url where v.visit_time >= ${unixMsToChromiumTime(day.start)} and v.visit_time < ${unixMsToChromiumTime(day.end)} and v.visit_duration >= ${MIN_VISIT_MS * 1000} order by v.visit_time`;
    const { stdout } = await run("sqlite3", ["-readonly", "-json", copy, query], {
      maxBuffer: 64 * 1024 * 1024,
    });
    const rows = rowsSchema.parse(stdout.trim() === "" ? [] : JSON.parse(stdout));
    const points: ActivityPoint[] = [];
    for (const row of rows) {
      const classification = classifyUrl(row.url);
      if (classification === null) continue;
      const start = chromiumTimeToUnixMs(row.visit_time);
      const end = start + Math.round(row.visit_duration / 1000);
      for (const at of [start, end]) {
        points.push({
          at,
          lane: classification.lane,
          label: classification.label,
          fixed: true,
          threadId: null,
        });
      }
    }
    return points;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
