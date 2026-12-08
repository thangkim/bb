import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { registerTokensCli } from "./cli.js";
import { tokenUsageRpcContract, type ThreadUsage } from "./contract.js";
import { createRecorder } from "./recorder.js";
import { createUsageStore, MIGRATIONS } from "./store.js";
import { computeThreadUsage } from "./usage.js";

export default async function tokenUsagePlugin(bb: BbPluginApi): Promise<void> {
  const db = bb.storage.database();
  bb.storage.migrate(db, MIGRATIONS);
  const store = createUsageStore(db);
  const recorder = createRecorder(bb, store);

  async function usageFor(threadId: string): Promise<ThreadUsage> {
    await recorder.sync(threadId);
    return computeThreadUsage(threadId, store.samples(threadId));
  }

  bb.rpc.register(tokenUsageRpcContract, {
    "usage.get": ({ threadId }) => usageFor(threadId),
  });

  bb.events.on("experimental_thread.events", ({ thread }) =>
    recorder.sync(thread.id),
  );
  bb.events.on("thread.idle", ({ thread }) => recorder.sync(thread.id));
  bb.events.on("thread.deleted", ({ thread }) => store.forget(thread.id));

  registerTokensCli(bb, usageFor);
}
