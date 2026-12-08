import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { USAGE_CHANGED_CHANNEL } from "./contract.js";
import type { UsageStore } from "./store.js";
import {
  normalizeBreakdown,
  tokenUsageEventDataSchema,
  type UsageSample,
} from "./usage.js";

const PAGE_SIZE = 100;

export function createRecorder(bb: BbPluginApi, store: UsageStore) {
  const running = new Map<string, Promise<void>>();
  const rerun = new Set<string>();

  async function drain(threadId: string): Promise<boolean> {
    let changed = false;
    for (;;) {
      const cursor = store.cursor(threadId);
      const rows = await bb.sdk.threads.events.list({
        threadId,
        types: ["thread/tokenUsage/updated"],
        order: "asc",
        afterSeq: String(cursor),
        limit: String(PAGE_SIZE),
      });
      if (rows.length === 0) return changed;
      const samples: UsageSample[] = [];
      for (const row of rows) {
        const parsed = tokenUsageEventDataSchema.safeParse(row.data);
        if (!parsed.success) {
          bb.log.warn(
            `token usage event ${row.id} on ${threadId} did not parse: ${parsed.error.message}`,
          );
          continue;
        }
        const { total, last, modelContextWindow } = parsed.data.tokenUsage;
        samples.push({
          seq: row.seq,
          turnId:
            row.scope.kind === "turn" ? row.scope.turnId : `seq-${row.seq}`,
          at: row.createdAt,
          total: normalizeBreakdown(total),
          last: normalizeBreakdown(last),
          contextWindow:
            modelContextWindow === null ? null : Math.round(modelContextWindow),
        });
      }
      const newest = Math.max(cursor, ...rows.map((row) => row.seq));
      store.record(threadId, samples, newest);
      if (samples.length > 0) changed = true;
      if (rows.length < PAGE_SIZE) return changed;
    }
  }

  async function run(threadId: string): Promise<void> {
    do {
      rerun.delete(threadId);
      try {
        if (await drain(threadId)) {
          bb.realtime.publish(USAGE_CHANGED_CHANNEL, { threadId });
        }
      } catch (error) {
        bb.log.warn(
          `token usage sync for ${threadId} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
    } while (rerun.has(threadId));
  }

  return {
    sync(threadId: string): Promise<void> {
      const active = running.get(threadId);
      if (active !== undefined) {
        rerun.add(threadId);
        return active;
      }
      const next = run(threadId).finally(() => {
        running.delete(threadId);
      });
      running.set(threadId, next);
      return next;
    },
  };
}

export type Recorder = ReturnType<typeof createRecorder>;
