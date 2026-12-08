import { MESSAGE_GROUP_SELECTOR } from "@thangkim/bb-host-dom";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  useRealtime,
  useRpc,
  type PluginMessageActionContext,
} from "@get-bb/plugin-sdk/app";
import { Popover, PopoverAnchor, PopoverContent } from "@bb/shared-ui/popover";
import {
  USAGE_CHANGED_CHANNEL,
  usageChangedSchema,
  type ThreadUsage,
  type tokenUsageRpcContract,
  type Usage,
} from "./contract.js";
import { exact } from "./format.js";
import { totalTokens, turnContaining } from "./usage.js";

interface Measurable {
  getBoundingClientRect(): DOMRect;
}

interface Target {
  id: number;
  anchor: Measurable;
  threadId: string;
  messageSeq: number;
  viaHover: boolean;
}

const TRIGGER = 'button[aria-label="Token usage"]';
const MESSAGE = MESSAGE_GROUP_SELECTOR;
const POPOVER = "[data-token-usage-popover]";
const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 200;

let target: Target | null = null;
let nextTargetId = 1;
let lastClick: Measurable | null = null;
let hoverOpening = false;
const listeners = new Set<() => void>();

function setTarget(next: Target | null) {
  target = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function captureClick(event: MouseEvent) {
  const element =
    event.target instanceof Element
      ? event.target.closest("button, [role='menuitem']")
      : null;
  if (element === null) {
    const point = new DOMRect(event.clientX, event.clientY, 0, 0);
    lastClick = { getBoundingClientRect: () => point };
    return;
  }
  const snapshot = element.getBoundingClientRect();
  lastClick = {
    getBoundingClientRect: () =>
      element.isConnected ? element.getBoundingClientRect() : snapshot,
  };
}

export function openTurnUsage(context: PluginMessageActionContext): void {
  const anchor = lastClick;
  if (anchor === null) return;
  setTarget({
    id: nextTargetId++,
    anchor,
    threadId: context.threadId,
    messageSeq: context.message.experimental_messageSeq,
    viaHover: hoverOpening,
  });
}

const COLUMNS = "grid grid-cols-[3.5rem_1fr_1fr_1fr] gap-x-3";
const CARD = "rounded-md border border-border px-3 py-2";

function percent(part: number, whole: number): number {
  return whole > 0 ? Math.min(100, (part / whole) * 100) : 0;
}

function UsageCells({ usage, strong }: { usage: Usage; strong?: boolean }) {
  const cell = `text-right tabular-nums ${strong ? "font-medium text-foreground" : ""}`;
  return (
    <>
      <span className={cell}>{exact(usage.input)}</span>
      <span className={cell}>{exact(usage.output)}</span>
      <span className={cell}>{exact(totalTokens(usage))}</span>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className={CARD}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="pt-1 text-sm font-semibold tabular-nums text-foreground">
        {exact(value)}
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 tabular-nums text-muted-foreground">
      <span>{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}

function SelectedTurn({
  view,
  messageSeq,
}: {
  view: ThreadUsage;
  messageSeq: number;
}) {
  const match = turnContaining(view.turns, messageSeq);
  if (match === null) {
    return (
      <p className="text-sm text-muted-foreground">
        No usage recorded for this message yet. Its turn may still be running,
        or it finished before this plugin started recording.
      </p>
    );
  }
  const { turn, number } = match;
  const { usage } = turn;
  const reused = percent(usage.cached, usage.input);
  return (
    <section className="flex flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium text-foreground">Turn tokens</h2>
        <span
          className="rounded-md bg-state-hover px-2 py-0.5 text-xs text-muted-foreground"
          title={new Date(turn.at).toLocaleString()}
        >
          Turn #{number}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Input" value={usage.input} />
        <Stat label="Output" value={usage.output} />
        <Stat label="Total" value={totalTokens(usage)} />
      </div>
      <p className="text-xs text-muted-foreground">
        All requests in this turn, shared by its messages.
      </p>
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-medium text-foreground">Input cache</h3>
          <span className="text-xs tabular-nums text-muted-foreground">
            {reused.toFixed(1)}% reused
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
          <div
            className="h-full rounded-full"
            style={{ width: `${reused}%`, backgroundColor: "var(--ansi-4)" }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
          <div>
            <div>Cache reads</div>
            <div className="pt-1 text-sm font-medium tabular-nums text-foreground">
              {exact(usage.cached)}
            </div>
          </div>
          <div>
            <div>New input</div>
            <div className="pt-1 text-sm font-medium tabular-nums text-foreground">
              {exact(usage.input - usage.cached)}
            </div>
          </div>
        </div>
      </div>
      <details className="group border-t border-border pt-2 text-xs">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
          <span className="text-xs group-open:rotate-90">▸</span>
          More details
        </summary>
        <div className="flex flex-col gap-1 pt-2">
          <Detail label="Cached input" value={exact(usage.cached)} />
          <Detail
            label="Uncached input"
            value={exact(usage.input - usage.cached)}
          />
          <Detail
            label="Reasoning output"
            value={usage.reasoning > 0 ? exact(usage.reasoning) : "Unavailable"}
          />
          {turn.contextWindow === null ? null : (
            <Detail
              label="Model context window"
              value={exact(turn.contextWindow)}
            />
          )}
        </div>
      </details>
    </section>
  );
}

function TurnTable({
  view,
  selected,
}: {
  view: ThreadUsage;
  selected: number | null;
}) {
  const newestFirst = view.turns
    .map((turn, index) => ({ turn, number: index + 1 }))
    .reverse();
  return (
    <details className="group border-t border-border pt-2 text-xs text-muted-foreground">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        <span className="text-xs group-open:rotate-90">▸</span>
        All turns ({view.turns.length})
      </summary>
      <div className="flex flex-col gap-1 pt-2">
        <div className={`${COLUMNS} border-b border-border pb-1`}>
          <span>Turn</span>
          <span className="text-right">Input</span>
          <span className="text-right">Output</span>
          <span className="text-right">Total</span>
        </div>
        <div className={`${COLUMNS} border-b border-border pb-1`}>
          <span className="font-medium text-foreground">Thread</span>
          <UsageCells usage={view.total} strong />
        </div>
        <div className="-mx-1 flex max-h-48 flex-col gap-1 overflow-y-auto px-1">
          {newestFirst.map(({ turn, number }) => (
            <div
              key={turn.turnId}
              className={`${COLUMNS} rounded-sm ${selected === number ? "bg-state-hover text-foreground" : ""}`}
              title={new Date(turn.at).toLocaleString()}
            >
              <span>#{number}</span>
              <UsageCells usage={turn.usage} />
            </div>
          ))}
          {view.earlier === null ? null : (
            <div
              className={COLUMNS}
              title="Turns that finished before this plugin started recording"
            >
              <span>Earlier</span>
              <UsageCells usage={view.earlier} />
            </div>
          )}
        </div>
        <p className="pt-2">
          Each step re-sends the whole conversation, so these counts add the
          same context many times. Most of the input is served from cache
          {view.total.cached > 0
            ? ` (${exact(view.total.cached)} cached in this thread)`
            : ""}
          .
        </p>
      </div>
    </details>
  );
}

function TurnUsageContent({
  threadId,
  messageSeq,
}: Pick<Target, "threadId" | "messageSeq">) {
  const rpc = useRpc<typeof tokenUsageRpcContract>();
  const [loaded, setLoaded] = useState<ThreadUsage | null>(null);
  const view = loaded?.threadId === threadId ? loaded : null;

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
    const changed = usageChangedSchema.safeParse(payload);
    if (changed.success && changed.data.threadId === threadId) void refresh();
  });

  if (view === null) {
    return (
      <p className="text-sm text-muted-foreground">Loading token usage…</p>
    );
  }
  if (view.turns.length === 0 && view.earlier === null) {
    return (
      <p className="text-sm text-muted-foreground">
        No token usage recorded for this thread yet.
      </p>
    );
  }
  const match = turnContaining(view.turns, messageSeq);
  return (
    <div className="flex flex-col gap-3">
      <SelectedTurn view={view} messageSeq={messageSeq} />
      <TurnTable view={view} selected={match?.number ?? null} />
    </div>
  );
}

function TurnUsagePopover({ current }: { current: Target }) {
  const anchor = useRef<Measurable>(current.anchor);
  return (
    <Popover open onOpenChange={(open) => (open ? undefined : setTarget(null))}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        side="top"
        align="end"
        className="w-[22rem] p-3"
        data-token-usage-popover=""
        onOpenAutoFocus={(event) => {
          if (current.viaHover) event.preventDefault();
        }}
      >
        <h1 className="pb-3 text-sm font-medium text-foreground">
          Message info
        </h1>
        <TurnUsageContent
          threadId={current.threadId}
          messageSeq={current.messageSeq}
        />
      </PopoverContent>
    </Popover>
  );
}

export function TurnUsageOverlay() {
  const current = useSyncExternalStore(subscribe, () => target);

  useEffect(() => {
    let openTimer: number | undefined;
    let closeTimer: number | undefined;
    let hovered: Element | null = null;

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const element = event.target instanceof Element ? event.target : null;
      const trigger = element?.closest(TRIGGER) ?? null;
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
      if (trigger !== null && trigger.closest(MESSAGE) !== null) {
        if (trigger === hovered && target !== null) return;
        openTimer = window.setTimeout(() => {
          hovered = trigger;
          hoverOpening = true;
          try {
            (trigger as HTMLElement).click();
          } finally {
            hoverOpening = false;
          }
        }, HOVER_OPEN_MS);
        return;
      }
      if (element?.closest(POPOVER) != null) return;
      if (target?.viaHover !== true) return;
      closeTimer = window.setTimeout(() => {
        hovered = null;
        setTarget(null);
      }, HOVER_CLOSE_MS);
    };

    document.addEventListener("click", captureClick, true);
    document.addEventListener("pointerover", onPointerOver);
    return () => {
      document.removeEventListener("click", captureClick, true);
      document.removeEventListener("pointerover", onPointerOver);
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
    };
  }, []);

  return current === null ? null : (
    <TurnUsagePopover key={current.id} current={current} />
  );
}
