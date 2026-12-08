import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  CONTEXT_WINDOW_CARD_SELECTOR,
  CONTEXT_WINDOW_RING_SELECTOR,
} from "@thangkim/bb-host-dom";
import {
  definePluginApp,
  useRealtime,
  useRpc,
  type PluginThreadHeaderActionProps,
} from "@get-bb/plugin-sdk/app";
import {
  USAGE_CHANGED_CHANNEL,
  usageChangedSchema,
  type ThreadUsage,
  type tokenUsageRpcContract,
} from "./contract.js";
import { exact } from "./format.js";
import { TurnUsageOverlay, openTurnUsage } from "./turn-usage-popover.js";
import { totalTokens } from "./usage.js";

const CONTEXT_RING = CONTEXT_WINDOW_RING_SELECTOR;
const CONTEXT_CARD = CONTEXT_WINDOW_CARD_SELECTOR;
const CARD_WATCH_MS = 1_000;

function ownContextRing(anchor: HTMLElement): Element | null {
  for (
    let node = anchor.parentElement;
    node !== null;
    node = node.parentElement
  ) {
    const ring = node.querySelector(CONTEXT_RING);
    if (ring !== null) return ring;
  }
  return null;
}

function useContextCardHost(anchor: RefObject<HTMLElement | null>) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const element = document.createElement("div");
    let observer: MutationObserver | null = null;
    let timer: number | undefined;

    const stop = () => {
      observer?.disconnect();
      observer = null;
      window.clearTimeout(timer);
    };
    const attach = () => {
      const card = document.querySelector(CONTEXT_CARD);
      if (card === null) return false;
      if (element.parentElement !== card) card.append(element);
      setHost(element);
      return true;
    };
    const watch = (event: Event) => {
      const ring =
        event.target instanceof Element
          ? event.target.closest(CONTEXT_RING)
          : null;
      if (ring === null || anchor.current === null) return;
      if (ring !== ownContextRing(anchor.current)) return;
      stop();
      if (attach()) return;
      observer = new MutationObserver(() => {
        if (attach()) stop();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      timer = window.setTimeout(stop, CARD_WATCH_MS);
    };

    document.addEventListener("pointerover", watch);
    document.addEventListener("focusin", watch);
    return () => {
      document.removeEventListener("pointerover", watch);
      document.removeEventListener("focusin", watch);
      stop();
      element.remove();
    };
  }, [anchor]);

  return host;
}

function ThreadTotals({ view }: { view: ThreadUsage }) {
  const row = (label: string, value: number, strong = false) => (
    <div className="flex items-baseline justify-between gap-2">
      <span className={strong ? "font-medium text-foreground" : undefined}>
        {label}
      </span>
      <span className={strong ? "font-medium text-foreground" : undefined}>
        {exact(value)}
      </span>
    </div>
  );
  return (
    <div className="mt-2 flex flex-col gap-1 border-t border-border pt-2 text-xs tabular-nums text-muted-foreground max-md:pointer-coarse:text-sm">
      {row("Thread total", totalTokens(view.total), true)}
      {row("Input", view.total.input)}
      {row("Output", view.total.output)}
      {view.total.cached > 0 ? row("Cached input", view.total.cached) : null}
    </div>
  );
}

function ContextRingTotals({ threadId }: PluginThreadHeaderActionProps) {
  const rpc = useRpc<typeof tokenUsageRpcContract>();
  const [loaded, setLoaded] = useState<ThreadUsage | null>(null);
  const view = loaded?.threadId === threadId ? loaded : null;
  const anchor = useRef<HTMLSpanElement>(null);
  const host = useContextCardHost(anchor);

  const refresh = useCallback(async () => {
    try {
      setLoaded(await rpc.call("usage.get", { threadId }));
    } catch {
      return;
    }
  }, [rpc, threadId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useRealtime(USAGE_CHANGED_CHANNEL, (payload) => {
    const parsed = usageChangedSchema.safeParse(payload);
    if (parsed.success && parsed.data.threadId === threadId) void refresh();
  });

  const hasUsage =
    view !== null && (view.turns.length > 0 || view.earlier !== null);
  return (
    <>
      <span ref={anchor} hidden />
      {host !== null && hasUsage
        ? createPortal(<ThreadTotals view={view} />, host)
        : null}
    </>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_threadHeaderAction({
    id: "token-usage",
    title: "Token usage",
    component: ContextRingTotals,
  });
  app.slots.experimental_appOverlay({
    id: "turn-usage",
    component: TurnUsageOverlay,
  });
  app.slots.messageAction({
    id: "token-usage",
    title: "Token usage",
    icon: "Coins",
    run: openTurnUsage,
  });
});
