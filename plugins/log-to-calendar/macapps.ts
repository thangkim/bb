import { execFile } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { ActivityPoint } from "./blocks.js";
import { MIN_VISIT_MS, classifyApp } from "./sources.js";

const run = promisify(execFile);

const KNOWLEDGE_DB = join(
  homedir(),
  "Library/Application Support/Knowledge/knowledgeC.db",
);
const CORE_DATA_EPOCH_OFFSET_S = 978_307_200;

const rowsSchema = z.array(
  z.object({
    bundle_id: z.string(),
    start_s: z.number(),
    end_s: z.number(),
  }),
);

export async function readMacAppPoints(
  day: { start: number; end: number },
  warn: (message: string) => void,
  dbPath: string = KNOWLEDGE_DB,
): Promise<ActivityPoint[]> {
  const dir = await mkdtemp(join(tmpdir(), "log-to-calendar-"));
  try {
    const copy = join(dir, "knowledgeC.db");
    try {
      await copyFile(dbPath, copy);
    } catch (error) {
      warn(
        `Mac app usage is unreadable (${error instanceof Error ? error.message : String(error)}). Give BB Full Disk Access.`,
      );
      return [];
    }
    for (const suffix of ["-wal", "-shm"]) {
      await copyFile(`${dbPath}${suffix}`, `${copy}${suffix}`).catch(() => undefined);
    }
    const startS = Math.floor(day.start / 1000) - CORE_DATA_EPOCH_OFFSET_S;
    const endS = Math.floor(day.end / 1000) - CORE_DATA_EPOCH_OFFSET_S;
    const query = `select ZVALUESTRING as bundle_id, ZSTARTDATE as start_s, ZENDDATE as end_s from ZOBJECT where ZSTREAMNAME = '/app/usage' and ZSTARTDATE >= ${startS} and ZSTARTDATE < ${endS} and (ZENDDATE - ZSTARTDATE) >= ${MIN_VISIT_MS / 1000} order by ZSTARTDATE`;
    const { stdout } = await run("sqlite3", ["-json", copy, query], {
      maxBuffer: 64 * 1024 * 1024,
    });
    const rows = rowsSchema.parse(stdout.trim() === "" ? [] : JSON.parse(stdout));
    const points: ActivityPoint[] = [];
    for (const row of rows) {
      const classification = classifyApp(row.bundle_id);
      if (classification === null) continue;
      for (const seconds of [row.start_s, row.end_s]) {
        points.push({
          at: (seconds + CORE_DATA_EPOCH_OFFSET_S) * 1000,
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
