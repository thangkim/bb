import { randomUUID } from "node:crypto";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  AGENTATION_MENTION_PROVIDER_ID,
  bundleSchema,
  feedbackRecordSchema,
  feedbackSchema,
  formatFeedbackContext,
} from "./agentation.js";
import {
  BUNDLE_MIGRATIONS,
  createBundleStore,
  type FetchLike,
} from "./npm-source.js";

const STORAGE_PREFIX = "feedback:";

export const agentationRpcContract = defineRpcContract({
  bundle: {
    input: z.object({ force: z.boolean() }).strict(),
    output: bundleSchema,
  },
  save: {
    input: feedbackSchema,
    output: z.object({ id: z.string() }).strict(),
  },
});

export interface AgentationServerOptions {
  fetchImpl?: FetchLike;
}

export function createAgentationServer(options: AgentationServerOptions = {}) {
  return async function plugin(bb: BbPluginApi) {
    const db = bb.storage.database();
    bb.storage.migrate(db, BUNDLE_MIGRATIONS);
    const store = createBundleStore({
      db,
      fetchImpl: options.fetchImpl ?? ((url, init) => fetch(url, init)),
    });

    bb.rpc.register(agentationRpcContract, {
      async bundle({ force }) {
        const bundle = await store.get({ force });
        if (bundle.updateError !== null) {
          bb.log.warn(`Agentation update check failed: ${bundle.updateError}`);
        }
        return bundle;
      },
      async save(feedback) {
        const id = randomUUID();
        await bb.storage.kv.set(`${STORAGE_PREFIX}${id}`, { ...feedback, id });
        return { id };
      },
    });

    bb.ui.registerMentionProvider({
      id: AGENTATION_MENTION_PROVIDER_ID,
      label: "Agentation feedback",
      search: () => [],
      async resolve(id) {
        const parsed = feedbackRecordSchema.safeParse(
          await bb.storage.kv.get(`${STORAGE_PREFIX}${id}`),
        );
        if (!parsed.success) {
          throw new Error("This Agentation feedback is no longer available");
        }
        return { context: formatFeedbackContext(parsed.data) };
      },
    });
  };
}

export default createAgentationServer();
