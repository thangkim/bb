import { useCallback, useEffect, useState } from "react";
import { CHROME_SUBTLE_ICON_BUTTON_FOREGROUND_CLASS } from "@/components/ui/chrome-style-tokens";
import { COARSE_POINTER_HEADER_ICON_BUTTON_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import {
  definePluginApp,
  useComposer,
  useRpc,
  type ExperimentalPluginBrowserToolbarActionProps,
  type JsonValue,
} from "@get-bb/plugin-sdk/app";
import {
  AGENTATION_MENTION_PROVIDER_ID,
  feedbackMentionLabel,
  pageMessageSchema,
  pageStateSchema,
  type Bundle,
  type Feedback,
} from "./agentation.js";
import {
  BRIDGE_EXPRESSION,
  STATE_EXPRESSION,
  UNMOUNT_EXPRESSION,
  buildMountExpression,
} from "./page-script.js";
import type { agentationRpcContract } from "./server.js";

const BUNDLE_REUSE_MS = 10 * 60 * 1000;
const REMOUNT_RETRY_MS = 1000;

const enabledTabs = new Set<string>();
let bundleCache: { loadedAt: number; promise: Promise<Bundle> } | null = null;

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function loadBundle(
  rpc: ReturnType<typeof useRpc<typeof agentationRpcContract>>,
  fresh: boolean,
): Promise<Bundle> {
  const cached = bundleCache;
  if (
    !fresh &&
    cached !== null &&
    Date.now() - cached.loadedAt < BUNDLE_REUSE_MS
  ) {
    return cached.promise;
  }
  const promise = rpc.call("bundle", { force: false });
  bundleCache = { loadedAt: Date.now(), promise };
  promise.catch(() => {
    if (bundleCache?.promise === promise) {
      bundleCache = null;
    }
  });
  return promise;
}

export function AgentationAction({
  tabId,
  url,
  experimental_page: page,
}: ExperimentalPluginBrowserToolbarActionProps) {
  const composer = useComposer();
  const rpc = useRpc<typeof agentationRpcContract>();
  const [enabled, setEnabled] = useState(enabledTabs.has(tabId));
  const [count, setCount] = useState(0);
  const [version, setVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applyState = useCallback((value: JsonValue) => {
    const parsed = pageStateSchema.safeParse(value);
    if (parsed.success && parsed.data !== null) {
      setEnabled(true);
      setCount(parsed.data.count);
      setVersion(parsed.data.version);
    }
    return parsed.success && parsed.data !== null;
  }, []);

  const mount = useCallback(
    async (fresh: boolean) => {
      if (page === null) {
        return;
      }
      const bundle = await loadBundle(rpc, fresh);
      await page.evaluate(BRIDGE_EXPRESSION);
      applyState(
        await page.evaluate(
          buildMountExpression(bundle.source, bundle.version),
          {
            world: "main",
          },
        ),
      );
    },
    [applyState, page, rpc],
  );

  const addToPrompt = useCallback(
    async (feedback: Feedback) => {
      const saved = await rpc.call("save", feedback);
      composer.insert(
        [
          composer.text.length === 0 || /\s$/.test(composer.text) ? "" : " ",
          {
            provider: AGENTATION_MENTION_PROVIDER_ID,
            id: saved.id,
            label: feedbackMentionLabel(feedback),
          },
          " ",
        ],
        { at: "end" },
      );
      composer.focus();
    },
    [composer, rpc],
  );

  useEffect(() => {
    if (page === null) {
      return;
    }
    return page.onMessage((data) => {
      const parsed = pageMessageSchema.safeParse(data);
      if (!parsed.success) {
        return;
      }
      if (parsed.data.type === "count") {
        setCount(parsed.data.count);
        return;
      }
      const { type: _type, ...feedback } = parsed.data;
      addToPrompt(feedback).then(
        () => setError(null),
        (cause: unknown) => setError(errorMessage(cause)),
      );
    });
  }, [addToPrompt, page]);

  useEffect(() => {
    if (page === null) {
      return;
    }
    let retry: number | undefined;
    const sync = async () => {
      const mounted = applyState(
        await page.evaluate(STATE_EXPRESSION, { world: "main" }),
      );
      if (!mounted && enabledTabs.has(tabId)) {
        await mount(false);
      }
    };
    const report = (cause: unknown) => setError(errorMessage(cause));
    sync().catch(report);
    if (enabledTabs.has(tabId)) {
      retry = window.setTimeout(() => {
        sync().catch(report);
      }, REMOUNT_RETRY_MS);
    }
    return () => window.clearTimeout(retry);
  }, [applyState, mount, page, tabId, url]);

  const toggle = useCallback(() => {
    if (page === null) {
      return;
    }
    setError(null);
    if (enabled) {
      enabledTabs.delete(tabId);
      setEnabled(false);
      setCount(0);
      page
        .evaluate(UNMOUNT_EXPRESSION, { world: "main" })
        .catch((cause: unknown) => setError(errorMessage(cause)));
      return;
    }
    enabledTabs.add(tabId);
    setEnabled(true);
    mount(true).catch((cause: unknown) => {
      enabledTabs.delete(tabId);
      setEnabled(false);
      setError(errorMessage(cause));
    });
  }, [enabled, mount, page, tabId]);

  const label =
    page === null
      ? "Agentation is available in the desktop app"
      : enabled
        ? "Hide Agentation"
        : "Show Agentation";
  const title =
    error ?? (version === null || !enabled ? label : `${label} (v${version})`);
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={enabled}
      disabled={page === null}
      onClick={toggle}
      title={title}
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-md transition-colors hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
        COARSE_POINTER_HEADER_ICON_BUTTON_CLASS,
        enabled
          ? "bg-state-active text-foreground"
          : CHROME_SUBTLE_ICON_BUTTON_FOREGROUND_CLASS,
        error !== null && "text-destructive",
      )}
    >
      <Icon name="Target" aria-hidden />
      {count > 0 ? (
        <span
          data-testid="agentation-count"
          className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs leading-none text-primary-foreground"
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_browserToolbarAction({
    id: "agentation",
    title: "Agentation",
    component: AgentationAction,
  });
});
