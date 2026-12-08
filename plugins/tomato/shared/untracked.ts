import type { BbPluginApi } from "@get-bb/plugin-sdk";

export const UNTRACKED_METADATA_KEY = "untracked";

const UNTRACKED_LIMIT = 200;
const recent = new Set<string>();

export function isUntrackedThread(
  threadId: string,
  pluginMetadata: { readonly [key: string]: unknown },
): boolean {
  return recent.has(threadId) || pluginMetadata[UNTRACKED_METADATA_KEY] === true;
}

export async function markUntrackedThread(
  bb: BbPluginApi,
  threadId: string,
): Promise<void> {
  recent.add(threadId);
  while (recent.size > UNTRACKED_LIMIT) {
    const oldest = recent.values().next().value;
    if (oldest === undefined) break;
    recent.delete(oldest);
  }
  try {
    await bb.sdk.threads.updatePluginMetadata({
      threadId,
      set: { [UNTRACKED_METADATA_KEY]: true },
    });
  } catch (error) {
    bb.log.warn(
      `failed to persist untracked mark on ${threadId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

export function isRecentlyUntracked(threadId: string): boolean {
  return recent.has(threadId);
}
