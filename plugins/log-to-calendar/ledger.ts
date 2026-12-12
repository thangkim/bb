import { z } from "zod";

const batchSchema = z.object({
  id: z.string(),
  date: z.string(),
  createdAt: z.number(),
  eventIds: z.array(z.string()),
  revertedAt: z.number().nullable(),
});

const ledgerSchema = z.array(batchSchema);

export type Batch = z.infer<typeof batchSchema>;

export interface LedgerStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

const KEY = "ledger";
const MAX_BATCHES = 200;

export function createLedger(storage: LedgerStorage) {
  async function load(): Promise<Batch[]> {
    const parsed = ledgerSchema.safeParse(await storage.get(KEY));
    return parsed.success ? parsed.data : [];
  }
  async function save(batches: Batch[]): Promise<void> {
    await storage.set(KEY, batches.slice(-MAX_BATCHES));
  }
  return {
    load,
    async add(batch: Omit<Batch, "revertedAt">): Promise<void> {
      await save([...(await load()), { ...batch, revertedAt: null }]);
    },
    async activeForDate(date: string): Promise<Batch | null> {
      const batches = await load();
      return (
        [...batches]
          .reverse()
          .find((batch) => batch.date === date && batch.revertedAt === null) ??
        null
      );
    },
    async lastActive(): Promise<Batch | null> {
      const batches = await load();
      return (
        [...batches].reverse().find((batch) => batch.revertedAt === null) ?? null
      );
    },
    async markReverted(id: string, at: number): Promise<void> {
      await save(
        (await load()).map((batch) =>
          batch.id === id ? { ...batch, revertedAt: at } : batch,
        ),
      );
    },
    async recordProgress(id: string, eventIds: string[]): Promise<void> {
      await save(
        (await load()).map((batch) =>
          batch.id === id ? { ...batch, eventIds } : batch,
        ),
      );
    },
  };
}
