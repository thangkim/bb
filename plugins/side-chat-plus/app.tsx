import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  definePluginApp,
  experimental_Icon as Icon,
  Markdown,
  ThreadChat,
  useBbNavigate,
  useRealtime,
  useSdk,
  type PluginMessageActionContext,
  type PluginThreadPanelActionContext,
  type PluginThreadPanelProps,
  type ThreadChatMessageAction,
} from "@get-bb/plugin-sdk/app";

const PLUGIN_ID = "side-chat-plus";
const PANEL_ACTION_ID = "side-chat";

const PANEL_TAB_TITLE = "Side chat";

const TITLE_CHANNEL = "side-chat:title";

const TITLE_MAX_LENGTH = 60;

type SideChatPanelParams = {
  threadId: string;
  sourceThreadId: string;
  sourceMessageText: string;
  sourceSeqEnd: number | null;
};

export function parsePanelParams(value: unknown): SideChatPanelParams | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.threadId !== "string" ||
    record.threadId.length === 0 ||
    typeof record.sourceThreadId !== "string" ||
    record.sourceThreadId.length === 0
  ) {
    return null;
  }
  return {
    threadId: record.threadId,
    sourceThreadId: record.sourceThreadId,
    sourceMessageText:
      typeof record.sourceMessageText === "string"
        ? record.sourceMessageText
        : "",
    sourceSeqEnd:
      typeof record.sourceSeqEnd === "number" ? record.sourceSeqEnd : null,
  };
}

async function callBackendRpc(
  method: string,
  input: unknown,
): Promise<unknown> {
  const response = await fetch(
    `/api/v1/plugins/${PLUGIN_ID}/rpc/${encodeURIComponent(method)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input ?? null),
    },
  );
  const body = (await response.json().catch(() => null)) as {
    ok?: unknown;
    result?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok || body?.ok !== true) {
    const structuredMessage =
      typeof body?.error === "object" &&
      body.error !== null &&
      typeof (body.error as { message?: unknown }).message === "string"
        ? String((body.error as { message: string }).message)
        : null;
    throw new Error(
      structuredMessage ?? `rpc "${method}" failed (HTTP ${response.status})`,
    );
  }
  return body.result;
}

function createdThreadId(result: unknown): string {
  if (
    typeof result === "object" &&
    result !== null &&
    typeof (result as { threadId?: unknown }).threadId === "string"
  ) {
    return (result as { threadId: string }).threadId;
  }
  throw new Error("Plugin returned an unexpected createSideChat response.");
}

interface OpenSideChatArgs {
  sourceThreadId: string;
  anchorText: string;
  sourceSeqEnd: number | null;
  openPanel(options: { title: string; params: SideChatPanelParams }): boolean;
}

const inFlightOpens = new Map<string, Promise<void>>();

function openKey({
  sourceThreadId,
  anchorText,
  sourceSeqEnd,
}: Pick<
  OpenSideChatArgs,
  "sourceThreadId" | "anchorText" | "sourceSeqEnd"
>): string {
  return `${sourceThreadId}|${sourceSeqEnd ?? "tip"}|${anchorText}`;
}

function openSideChat(args: OpenSideChatArgs): Promise<void> {
  const key = openKey(args);
  const pending = inFlightOpens.get(key);
  if (pending !== undefined) {
    return pending;
  }
  const run = createAndOpenSideChat(args);
  inFlightOpens.set(key, run);
  run.then(
    () => inFlightOpens.delete(key),
    () => inFlightOpens.delete(key),
  );
  return run;
}

async function createAndOpenSideChat({
  sourceThreadId,
  anchorText,
  sourceSeqEnd,
  openPanel,
}: OpenSideChatArgs): Promise<void> {
  let threadId: string;
  try {
    threadId = createdThreadId(
      await callBackendRpc("createSideChat", {
        sourceThreadId,
        ...(sourceSeqEnd !== null ? { sourceSeqEnd } : {}),
        anchorText,
      }),
    );
  } catch (error) {
    toast.error(
      `Failed to start side chat: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    throw error;
  }
  openPanel({
    title: PANEL_TAB_TITLE,
    params: {
      threadId,
      sourceThreadId,
      sourceMessageText: anchorText,
      sourceSeqEnd,
    },
  });
}

async function promoteSideChat(
  sdk: ReturnType<typeof useSdk>,
  navigate: ReturnType<typeof useBbNavigate>,
  threadId: string,
): Promise<void> {
  try {
    await sdk.threads.update({
      threadId,
      parentThreadId: null,
      visibility: "visible",
    });
    navigate.toThread(threadId);
    toast.success("Side chat is now a main thread");
  } catch (error) {
    toast.error(
      `Failed to make main thread: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

function ReplyingTo({ anchorText }: { anchorText: string }) {
  const trimmed = anchorText.trim();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const measureRef = useCallback((node: HTMLDivElement | null) => {
    if (node !== null) {
      setOverflows(node.scrollHeight > node.clientHeight + 1);
    }
  }, []);
  if (trimmed.length === 0) {
    return null;
  }
  const clamped = !expanded;
  return (
    <div className="mx-1 mb-2 flex flex-col items-start gap-1">
      <span className="text-xs leading-none text-muted-foreground">
        <Icon
          name="CornerDownRight"
          className="mr-1 inline-block size-3 align-middle"
        />
        Replying to
      </span>
      <div
        className={`max-w-full rounded-md bg-surface-recessed p-1.5 text-xs leading-5 text-foreground ${
          overflows ? "cursor-pointer" : ""
        }`}
        role={overflows ? "button" : undefined}
        title={
          overflows ? (expanded ? "Collapse" : "Show full message") : undefined
        }
        onClick={overflows ? () => setExpanded((value) => !value) : undefined}
      >
        <div
          ref={measureRef}
          className={
            clamped
              ? "max-h-20 overflow-hidden break-words " +
                (overflows
                  ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-1.25rem),transparent)]"
                  : "")
              : "break-words"
          }
        >
          <Markdown
            content={trimmed}
            className="text-xs leading-5 [&_blockquote]:my-1 [&_h1]:mb-1 [&_h1]:mt-0 [&_h1]:text-sm [&_h2]:mb-1 [&_h2]:mt-0 [&_h2]:text-sm [&_h3]:mb-1 [&_h3]:mt-0 [&_h3]:text-xs [&_li]:mb-0 [&_ol]:mb-1 [&_p]:mb-1 [&_ul]:mb-1"
          />
        </div>
      </div>
    </div>
  );
}

function titleEventFor(payload: unknown, threadId: string): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const record = payload as Record<string, unknown>;
  return record.threadId === threadId && typeof record.title === "string"
    ? record.title
    : null;
}

function useSideChatTitle(threadId: string | null) {
  const sdk = useSdk();
  const [title, setTitle] = useState<string | null>(null);

  useEffect(() => {
    if (threadId === null) return;
    let cancelled = false;
    setTitle(null);
    Promise.resolve()
      .then(() => sdk.threads.get({ threadId }))
      .then(
        (thread) => {
          if (!cancelled) setTitle(thread.title?.trim() || null);
        },
        () => {},
      );
    return () => {
      cancelled = true;
    };
  }, [sdk, threadId]);

  useRealtime(TITLE_CHANNEL, (payload: unknown) => {
    if (threadId === null) return;
    const next = titleEventFor(payload, threadId);
    if (next !== null) setTitle(next);
  });

  const rename = useCallback(
    async (next: string) => {
      if (threadId === null) return;
      const previous = title;
      setTitle(next);
      try {
        await sdk.threads.update({ threadId, title: next });
      } catch (error) {
        setTitle(previous);
        toast.error(
          `Failed to rename side chat: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    },
    [sdk, threadId, title],
  );

  return { title, rename };
}

function useTabLabel(
  title: string | null,
  params: PluginThreadPanelProps["params"],
) {
  const navigate = useBbNavigate();
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (title === null || params === null || applied.current === title) {
      return;
    }
    applied.current = title;
    navigate.openThreadPanel({ actionId: PANEL_ACTION_ID, title, params });
  }, [navigate, params, title]);
}

function SideChatTitle({
  title,
  onRename,
  onPromote,
}: {
  title: string | null;
  onRename: (title: string) => void;
  onPromote: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;

  const commit = () => {
    if (draft === null) return;
    const next = draft.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH);
    setDraft(null);
    if (next !== "" && next !== title) onRename(next);
  };

  if (editing) {
    return (
      <div className="flex h-8 shrink-0 items-center px-2">
        <input
          autoFocus
          aria-label="Side chat title"
          value={draft}
          maxLength={TITLE_MAX_LENGTH}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              setDraft(null);
            }
          }}
          className="h-6 w-full min-w-0 rounded-md border border-input bg-background px-1.5 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
      </div>
    );
  }

  return (
    <div className="flex h-8 shrink-0 items-center gap-1 px-2">
      <button
        type="button"
        aria-label="Rename side chat"
        title="Rename side chat"
        onClick={() => setDraft(title ?? "")}
        className="group flex h-6 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-left text-sm hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span
          className={`truncate ${title === null ? "text-muted-foreground" : "text-foreground"}`}
        >
          {title ?? "Naming after the first reply…"}
        </span>
        <Icon
          name="Edit"
          className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100"
        />
      </button>
      <button
        type="button"
        aria-label="Make main thread"
        title="Make main thread"
        onClick={onPromote}
        className="ml-auto flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Icon name="ArrowUpRight" className="size-3.5" />
        Make main thread
      </button>
    </div>
  );
}

const TAB_DRAG_MIN_DISTANCE_PX = 48;
const TAB_MENU_ROW_ATTRIBUTE = "data-side-chat-move-out";
const TAB_MENU_LABEL_SUFFIX = " tab actions";
const THREAD_PATH_PATTERN = /\/threads\/(thr_[A-Za-z0-9]+)/;

export function threadIdFromPath(pathname: string): string | null {
  return THREAD_PATH_PATTERN.exec(pathname)?.[1] ?? null;
}

export function tabLabelFromMenuLabel(menuLabel: string | null): string | null {
  if (menuLabel === null || !menuLabel.endsWith(TAB_MENU_LABEL_SUFFIX)) {
    return null;
  }
  return menuLabel.slice(0, -TAB_MENU_LABEL_SUFFIX.length);
}

interface SideChatCandidate {
  id: string;
  title: string | null;
  visibility: string;
}

export function matchSideChatByLabel(
  candidates: readonly SideChatCandidate[],
  label: string,
): string | null {
  const matches = candidates.filter(
    (thread) =>
      thread.visibility === "hidden" &&
      (thread.title?.trim() || PANEL_TAB_TITLE) === label,
  );
  return matches.length === 1 ? matches[0].id : null;
}

function tabElementFrom(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const content = target.closest("[data-secondary-panel-tab-content]");
  if (content === null) return null;
  let node: Element | null = target;
  while (node !== null && node.parentElement !== content) {
    node = node.parentElement;
  }
  return node instanceof HTMLElement ? node : null;
}

function SideChatTabMenuBridge() {
  const sdk = useSdk();
  const navigate = useBbNavigate();

  useEffect(() => {
    let pending: Promise<string | null> = Promise.resolve(null);
    let pendingLabel: string | null = null;

    const lookup = (tab: HTMLElement): Promise<string | null> | null => {
      const sourceThreadId = threadIdFromPath(window.location.href);
      if (sourceThreadId === null) return null;
      const label = tab.textContent?.trim() ?? "";
      return Promise.resolve()
        .then(() =>
          sdk.threads.list({
            sourceThreadId,
            originKind: "fork",
            includeHidden: true,
            archived: false,
          }),
        )
        .then((threads) => matchSideChatByLabel(threads, label))
        .catch(() => null);
    };

    const onContextMenu = (event: MouseEvent) => {
      const tab = tabElementFrom(event.target);
      const result = tab === null ? null : lookup(tab);
      if (tab === null || result === null) {
        pendingLabel = null;
        pending = Promise.resolve(null);
        return;
      }
      pendingLabel = tab.textContent?.trim() ?? "";
      pending = result;
    };

    let drag: {
      startX: number;
      startY: number;
      aside: Element | null;
      threadId: Promise<string | null>;
    } | null = null;

    const onPointerDown = (event: PointerEvent) => {
      drag = null;
      if (event.button !== 0) return;
      const tab = tabElementFrom(event.target);
      const result = tab === null ? null : lookup(tab);
      if (tab === null || result === null) return;
      drag = {
        startX: event.clientX,
        startY: event.clientY,
        aside: tab.closest("aside"),
        threadId: result,
      };
    };

    const onPointerUp = (event: PointerEvent) => {
      const current = drag;
      drag = null;
      if (current === null || current.aside === null) return;
      const distance = Math.hypot(
        event.clientX - current.startX,
        event.clientY - current.startY,
      );
      if (distance < TAB_DRAG_MIN_DISTANCE_PX) return;
      const dropTarget = document.elementFromPoint(
        event.clientX,
        event.clientY,
      );
      if (dropTarget === null || current.aside.contains(dropTarget)) return;
      if (dropTarget.closest('[role="menu"]') !== null) return;
      void current.threadId.then((threadId) => {
        if (threadId !== null) void promoteSideChat(sdk, navigate, threadId);
      });
    };

    const addRow = async (menu: HTMLElement) => {
      const label = tabLabelFromMenuLabel(menu.getAttribute("aria-label"));
      if (label === null || label !== pendingLabel) return;
      const threadId = await pending;
      if (
        threadId === null ||
        !menu.isConnected ||
        menu.querySelector(`[${TAB_MENU_ROW_ATTRIBUTE}]`) !== null
      ) {
        return;
      }
      const template = menu.querySelector<HTMLElement>('[role="menuitem"]');
      if (template === null) return;
      const row = template.cloneNode(false) as HTMLElement;
      row.removeAttribute("data-disabled");
      row.removeAttribute("aria-disabled");
      row.removeAttribute("data-highlighted");
      row.setAttribute(TAB_MENU_ROW_ATTRIBUTE, "");
      row.textContent = "Move out of parent thread";
      row.addEventListener("pointerenter", () => row.focus());
      row.addEventListener("click", () => {
        menu.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
        void promoteSideChat(sdk, navigate, threadId);
      });
      const separator = document.createElement("div");
      separator.setAttribute("role", "separator");
      separator.className =
        menu.querySelector('[role="separator"]')?.className ?? "";
      menu.prepend(row, separator);
    };

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          const menu = node.matches('[role="menu"]')
            ? node
            : node.querySelector<HTMLElement>('[role="menu"]');
          if (menu !== null) void addRow(menu);
        }
      }
    });
    document.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp, true);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      observer.disconnect();
    };
  }, [navigate, sdk]);

  return null;
}

function SideChatPanel({ params }: PluginThreadPanelProps) {
  const sdk = useSdk();
  const parsed = parsePanelParams(params);
  const sideChatThreadId = parsed?.threadId ?? null;
  const sourceThreadId = parsed?.sourceThreadId ?? null;
  const { title, rename } = useSideChatTitle(sideChatThreadId);
  useTabLabel(parsed === null ? null : title, params);

  const navigate = useBbNavigate();
  const promote = useCallback(async () => {
    if (sideChatThreadId === null) return;
    await promoteSideChat(sdk, navigate, sideChatThreadId);
  }, [navigate, sdk, sideChatThreadId]);

  const sendToMain = useCallback(
    async (message: { text: string; threadId: string }) => {
      if (sourceThreadId === null || sideChatThreadId === null) return;
      const text = message.text.trim();
      if (text.length === 0) return;
      try {
        await sdk.threads.queuedMessages.create({
          threadId: sourceThreadId,
          input: [{ type: "text", text, mentions: [] }],
          senderThreadId: sideChatThreadId,
        });
        toast.success("Sent to main thread");
      } catch (error) {
        toast.error(
          `Failed to send to main thread: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    },
    [sdk, sideChatThreadId, sourceThreadId],
  );

  if (parsed === null) {
    return (
      <div className="p-3 text-sm text-muted-foreground" role="alert">
        This side chat tab is missing its thread reference.
      </div>
    );
  }

  const messageActions: ThreadChatMessageAction[] = [
    {
      id: "send-to-main",
      title: "Send to main thread",
      icon: "ArrowTurnBackward",
      roles: ["assistant"],
      run: (message) => sendToMain(message),
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SideChatTitle
        title={title}
        onRename={(next) => void rename(next)}
        onPromote={() => void promote()}
      />
      <ThreadChat
        threadId={parsed.threadId}
        variant="compact"
        layout="contained"
        permissionPolicy="editable"
        className="min-h-0 flex-1"
        leadingContent={<ReplyingTo anchorText={parsed.sourceMessageText} />}
        messageActions={messageActions}
      />
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "side-chat-tab-menu",
    component: SideChatTabMenuBridge,
  });
  app.slots.messageAction({
    id: "reply-in-side-chat",
    title: "Reply in side chat",
    icon: "SideChat",
    async run(context: PluginMessageActionContext) {
      const anchorText = context.selectedText ?? context.message.text;
      await openSideChat({
        sourceThreadId: context.threadId,
        anchorText,
        sourceSeqEnd: context.message.sourceSeqEnd,
        openPanel: (options) =>
          context.openPanel({ actionId: PANEL_ACTION_ID, ...options }),
      });
    },
  });
  app.slots.threadPanelAction({
    id: PANEL_ACTION_ID,
    title: "Start side chat",
    icon: "SideChat",
    component: SideChatPanel,
    layout: "flush",
    async run(context: PluginThreadPanelActionContext) {
      await openSideChat({
        sourceThreadId: context.threadId,
        anchorText: "",
        sourceSeqEnd: null,
        openPanel: (options) => context.openPanel(options),
      });
    },
  });
});
