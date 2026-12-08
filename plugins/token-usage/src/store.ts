import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { Usage } from "./contract.js";
import type { UsageSample } from "./usage.js";

type Database = ReturnType<BbPluginApi["storage"]["database"]>;

export const MIGRATIONS = [
  `CREATE TABLE usage_events (
     thread_id TEXT NOT NULL,
     seq INTEGER NOT NULL,
     turn_id TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     total_input INTEGER NOT NULL,
     total_output INTEGER NOT NULL,
     total_cached INTEGER NOT NULL,
     total_reasoning INTEGER NOT NULL,
     last_input INTEGER NOT NULL,
     last_output INTEGER NOT NULL,
     last_cached INTEGER NOT NULL,
     last_reasoning INTEGER NOT NULL,
     context_window INTEGER,
     PRIMARY KEY (thread_id, seq)
   );
   CREATE TABLE usage_cursors (
     thread_id TEXT PRIMARY KEY,
     seq INTEGER NOT NULL
   );`,
];

const count = z.number().int().nonnegative();
const rowSchema = z.object({
  seq: count,
  turn_id: z.string(),
  created_at: count,
  total_input: count,
  total_output: count,
  total_cached: count,
  total_reasoning: count,
  last_input: count,
  last_output: count,
  last_cached: count,
  last_reasoning: count,
  context_window: count.nullable(),
});
const cursorSchema = z.object({ seq: count });

export function createUsageStore(db: Database) {
  const insert = db.prepare(
    `INSERT OR REPLACE INTO usage_events (
       thread_id, seq, turn_id, created_at,
       total_input, total_output, total_cached, total_reasoning,
       last_input, last_output, last_cached, last_reasoning, context_window
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const setCursor = db.prepare(
    `INSERT INTO usage_cursors (thread_id, seq) VALUES (?, ?)
     ON CONFLICT(thread_id) DO UPDATE SET seq = excluded.seq`,
  );

  function usageFrom(
    input: number,
    output: number,
    cached: number,
    reasoning: number,
  ): Usage {
    return { input, output, cached, reasoning };
  }

  return {
    cursor(threadId: string): number {
      const row = db
        .prepare("SELECT seq FROM usage_cursors WHERE thread_id = ?")
        .get(threadId);
      return row === undefined ? 0 : cursorSchema.parse(row).seq;
    },

    record(
      threadId: string,
      samples: readonly UsageSample[],
      cursor: number,
    ): void {
      for (const sample of samples) {
        insert.run(
          threadId,
          sample.seq,
          sample.turnId,
          sample.at,
          sample.total.input,
          sample.total.output,
          sample.total.cached,
          sample.total.reasoning,
          sample.last.input,
          sample.last.output,
          sample.last.cached,
          sample.last.reasoning,
          sample.contextWindow,
        );
      }
      setCursor.run(threadId, cursor);
    },

    samples(threadId: string): UsageSample[] {
      return db
        .prepare(
          "SELECT * FROM usage_events WHERE thread_id = ? ORDER BY seq ASC",
        )
        .all(threadId)
        .map((raw) => {
          const row = rowSchema.parse(raw);
          return {
            seq: row.seq,
            turnId: row.turn_id,
            at: row.created_at,
            total: usageFrom(
              row.total_input,
              row.total_output,
              row.total_cached,
              row.total_reasoning,
            ),
            last: usageFrom(
              row.last_input,
              row.last_output,
              row.last_cached,
              row.last_reasoning,
            ),
            contextWindow: row.context_window,
          };
        });
    },

    forget(threadId: string): void {
      db.prepare("DELETE FROM usage_events WHERE thread_id = ?").run(threadId);
      db.prepare("DELETE FROM usage_cursors WHERE thread_id = ?").run(threadId);
    },
  };
}

export type UsageStore = ReturnType<typeof createUsageStore>;
