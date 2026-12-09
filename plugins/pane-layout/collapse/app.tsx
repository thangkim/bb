import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  definePluginApp,
  experimental_THREAD_ACTION_GROUPS,
  experimental_usePluginId,
  experimental_useSidebarThreads,
  useBbNavigate,
  useSettings,
  useSidebarSplitLayout,
  type BbNavigate,
  type PluginSidebarSplitLayout,
  type PluginThreadActionItemInput,
  type PluginThreadAction,
} from "@get-bb/plugin-sdk/app";
import { cn } from "@bb/shared-ui/lib/utils";
import { subscribeBodyMutations } from "../body-mutations";
import {
  PANE_SELECTOR,
  TITLE_BAR_SELECTOR,
  isEditableTarget,
} from "@thangkim/bb-host-dom";
import {
  BAR_ATTRIBUTE,
  BAR_HOST_ATTRIBUTE,
  RAIL_ATTRIBUTE,
  STRIP_ATTRIBUTE,
  canCollapse,
  barHostCss,
  collapsedLayoutCss,
  createBrowserCollapsedPanesStorage,
  createCollapsedPaneStore,
  focusTargetAfterCollapse,
  latestCollapsed,
  minimizedThreadIds,
  newlyFocusedCollapsedPane,
  pruneCollapsed,
  withPane,
  withoutPane,
  type CollapsedPaneDisplay,
  type CollapsedPanes,
} from "./collapsed-panes";
import { usePaneLinkedWork } from "./linked-work";
import {
  AttentionDot,
  MinimizedChip,
  StripLinkedWork,
  ThreadStateIcon,
  UPRIGHT_VERTICAL_TEXT_CLASS,
  hasOpenPreview,
  isThreadRunning,
  paneLabel,
  restoreOpenPreview,
} from "./chip";
import { installBridgedDividerDrag } from "./bridged-divider";
import { installChromeInsets } from "./chrome-insets";
import { installHeaderClearance, titleBarReserveCss } from "./header-clearance";
import { resolveDisplayMode } from "./display-mode";
import {
  ancestorGridRoots,
  railSlot,
  readSplitDom,
  stampGridRoots,
} from "./split-dom";

export const collapsedPanes = createCollapsedPaneStore(
  createBrowserCollapsedPanesStorage(),
);
const minimizedThreadStore = createCollapsedPaneStore();

let latestLayout: PluginSidebarSplitLayout | null = null;
let latestNavigate: BbNavigate | null = null;

function useCollapsedPanes(): CollapsedPanes {
  return useSyncExternalStore(
    collapsedPanes.subscribe,
    collapsedPanes.get,
    collapsedPanes.get,
  );
}

function collapsePane(
  layout: PluginSidebarSplitLayout | null,
  navigate: BbNavigate | null,
  paneId: string,
): boolean {
  const collapsed = collapsedPanes.get();
  if (layout === null || !canCollapse(layout, collapsed, paneId)) return false;
  const target = focusTargetAfterCollapse(layout, collapsed, paneId);
  collapsedPanes.set(withPane(collapsed, paneId));
  if (target !== null) navigate?.toThread(target);
  return true;
}

function restorePane(
  paneId: string,
  threadId: string | null,
  navigate: BbNavigate | null,
): void {
  collapsedPanes.set(withoutPane(collapsedPanes.get(), paneId));
  if (threadId !== null) navigate?.toThread(threadId);
}

export interface MinimizeActionData {
  layout: PluginSidebarSplitLayout | null;
  collapsed: CollapsedPanes;
}

export function useMinimizeActionData(): MinimizeActionData {
  const layout = useSidebarSplitLayout();
  const collapsed = useCollapsedPanes();
  return useMemo(() => ({ layout, collapsed }), [layout, collapsed]);
}

export function minimizePaneAction({
  thread,
  data,
  navigate,
}: PluginThreadActionItemInput<MinimizeActionData>): PluginThreadAction | null {
  const pane = data.layout?.panes.find(
    (candidate) => candidate.threadId === thread.id,
  );
  if (
    pane === undefined ||
    !canCollapse(data.layout, data.collapsed, pane.paneId)
  ) {
    return null;
  }
  return {
    label: "Minimize pane",
    icon: "Minus",
    run: () => {
      collapsePane(data.layout, navigate, pane.paneId);
    },
  };
}

export const TRAY_ATTRIBUTE = "data-pane-collapse-tray";

function useTitleBar(active: boolean): HTMLElement | null {
  const [titleBar, setTitleBar] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!active) {
      setTitleBar(null);
      return;
    }
    const update = () => {
      setTitleBar((current) => {
        if (current?.isConnected) return current;
        const next = document.querySelector<HTMLElement>(TITLE_BAR_SELECTOR);
        return current === next ? current : next;
      });
    };
    update();
    return subscribeBodyMutations(update);
  }, [active]);
  return titleBar;
}

function useTitleBarTray(
  titleBar: HTMLElement | null,
  pluginId: string,
): HTMLElement | null {
  const [tray, setTray] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (titleBar === null) {
      setTray(null);
      return;
    }
    const element = document.createElement("div");
    element.dataset.bbPlugin = pluginId;
    element.setAttribute(TRAY_ATTRIBUTE, "");
    element.setAttribute("role", "group");
    element.setAttribute("aria-label", "Minimized threads");
    element.className =
      "flex min-w-0 flex-1 items-center gap-1 overflow-hidden px-2 [transform:translateY(var(--bb-macos-chrome-control-y,2px))]";
    titleBar.insertBefore(element, titleBar.children[1] ?? null);
    const reserveStyle = document.createElement("style");
    reserveStyle.dataset.bbPlugin = pluginId;
    reserveStyle.textContent = titleBarReserveCss(`[${TRAY_ATTRIBUTE}]`);
    document.head.append(reserveStyle);
    const uninstallClearance = installHeaderClearance(element);
    setTray(element);
    return () => {
      uninstallClearance();
      reserveStyle.remove();
      element.remove();
    };
  }, [titleBar, pluginId]);
  return tray;
}

function useDomRetry(active: boolean, placed: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active || placed) return;
    let frame = 0;
    const unsubscribe = subscribeBodyMutations(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTick((value) => value + 1));
    });
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [active, placed, tick]);
  return tick;
}

function useLeftRail(
  active: boolean,
  pluginId: string,
  layout: PluginSidebarSplitLayout | null,
): HTMLElement | null {
  const [rail, setRail] = useState<HTMLElement | null>(null);
  const layoutRef = useRef(layout);
  useLayoutEffect(() => {
    layoutRef.current = layout;
  });
  const paneKey =
    layout?.panes
      .map((pane) => `${pane.paneId}:${pane.threadId === null}`)
      .join("\n") ?? "";
  const retry = useDomRetry(active, rail !== null);
  useLayoutEffect(() => {
    const pane = active
      ? document.querySelector<HTMLElement>(PANE_SELECTOR)
      : null;
    const outermost =
      pane === null ? undefined : ancestorGridRoots(pane).at(-1);
    const slot =
      outermost === undefined || layoutRef.current === null
        ? null
        : railSlot(outermost, layoutRef.current);
    if (slot === null) {
      setRail(null);
      return;
    }
    const element = document.createElement("div");
    element.dataset.bbPlugin = pluginId;
    element.setAttribute(RAIL_ATTRIBUTE, "");
    element.setAttribute("role", "group");
    element.setAttribute("aria-label", "Minimized threads");
    element.className = "flex h-full min-h-0 shrink-0 flex-row";
    slot.parent.insertBefore(element, slot.before);
    setRail(element);
    return () => element.remove();
  }, [active, pluginId, paneKey, retry]);
  return rail;
}

function useTopBar(
  active: boolean,
  pluginId: string,
  paneKey: string,
): HTMLElement | null {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const retry = useDomRetry(active, bar !== null);
  useLayoutEffect(() => {
    const pane = active
      ? document.querySelector<HTMLElement>(PANE_SELECTOR)
      : null;
    const outermost =
      pane === null ? undefined : ancestorGridRoots(pane).at(-1);
    const host = outermost?.parentElement;
    if (outermost === undefined || host === null || host === undefined) {
      setBar(null);
      return;
    }
    const style = document.createElement("style");
    style.dataset.bbPlugin = pluginId;
    style.textContent = barHostCss();
    document.head.append(style);
    const element = document.createElement("div");
    element.dataset.bbPlugin = pluginId;
    element.setAttribute(BAR_ATTRIBUTE, "");
    element.setAttribute("role", "group");
    element.setAttribute("aria-label", "Minimized threads");
    element.className =
      "flex h-9 w-full shrink-0 items-center gap-1 overflow-hidden border-b border-border-seam px-2";
    host.setAttribute(BAR_HOST_ATTRIBUTE, "");
    host.insertBefore(element, outermost);
    const uninstallInsets = installChromeInsets(element);
    setBar(element);
    return () => {
      uninstallInsets();
      element.remove();
      host.removeAttribute(BAR_HOST_ATTRIBUTE);
      style.remove();
    };
  }, [active, pluginId, paneKey, retry]);
  return bar;
}

interface StripHost {
  paneId: string;
  threadId: string | null;
  element: HTMLElement;
  vertical: boolean;
}

function stripHosts(
  layout: PluginSidebarSplitLayout | null,
  collapsed: CollapsedPanes,
): StripHost[] {
  if (layout === null) return [];
  return [...collapsed].flatMap((paneId) => {
    const pane = layout.panes.find((candidate) => candidate.paneId === paneId);
    if (pane === undefined) return [];
    const element = [
      ...document.querySelectorAll<HTMLElement>(PANE_SELECTOR),
    ].find((candidate) => candidate.dataset.splitPaneId === pane.paneId);
    if (element === undefined) return [];
    const container = element.parentElement?.parentElement;
    const vertical =
      container === null ||
      container === undefined ||
      !getComputedStyle(container).flexDirection.startsWith("column");
    return [
      { paneId: pane.paneId, threadId: pane.threadId, element, vertical },
    ];
  });
}

interface CollapsedStripProps {
  pluginId: string;
  pane: HTMLElement;
  title: string;
  vertical: boolean;
  needsInput: boolean;
  finishedUnread: boolean;
  running: boolean;
  onRestore: () => void;
}

function CollapsedStrip({
  pluginId,
  pane,
  title,
  vertical,
  needsInput,
  finishedUnread,
  running,
  onRestore,
}: CollapsedStripProps) {
  const work = usePaneLinkedWork(pane);
  const label = paneLabel(title, work);
  return (
    <div
      data-bb-plugin={pluginId}
      {...{ [STRIP_ATTRIBUTE]: "" }}
      className="absolute inset-0 z-40 flex bg-background"
    >
      <button
        type="button"
        aria-label={`Restore ${label}${running ? ", running" : ""}${finishedUnread ? ", new reply" : ""}`}
        title={label}
        onClick={onRestore}
        className={cn(
          "flex size-full cursor-pointer items-center gap-2 overflow-hidden text-muted-foreground hover:bg-state-hover hover:text-foreground",
          vertical ? "flex-col py-3" : "flex-row px-3",
        )}
      >
        <span className="relative flex shrink-0">
          <ThreadStateIcon
            running={running}
            finishedUnread={finishedUnread}
            className="size-4"
          />
          {needsInput ? <AttentionDot /> : null}
        </span>
        <span
          className={cn(
            "min-h-0 min-w-0 truncate text-xs",
            vertical && UPRIGHT_VERTICAL_TEXT_CLASS,
          )}
        >
          {title}
        </span>
        {work === null ? null : (
          <StripLinkedWork work={work} vertical={vertical} />
        )}
      </button>
    </div>
  );
}

export function CollapsedPaneOverlay() {
  const layout = useSidebarSplitLayout();
  const navigate = useBbNavigate();
  const collapsed = useCollapsedPanes();
  const pluginId = experimental_usePluginId();
  const { threads } = experimental_useSidebarThreads();
  const focusedPaneId = useRef<string | null>(null);
  const [hosts, setHosts] = useState<StripHost[]>([]);
  const { values } = useSettings();
  const mode = resolveDisplayMode(values?.display);
  const titleBar = useTitleBar(collapsed.size > 0 && mode === "chips");
  const tray = useTitleBarTray(titleBar, pluginId);
  const rail = useLeftRail(
    collapsed.size > 0 && mode === "rail",
    pluginId,
    layout,
  );
  const bar = useTopBar(
    collapsed.size > 0 && mode === "bar",
    pluginId,
    layout?.panes.map((pane) => pane.paneId).join("\n") ?? "",
  );
  const display: CollapsedPaneDisplay =
    tray === null && rail === null && bar === null ? "strip" : "hidden";

  useEffect(() => {
    latestLayout = layout;
    latestNavigate = navigate;
  }, [layout, navigate]);

  useEffect(() => {
    minimizedThreadStore.set(minimizedThreadIds(layout, collapsed));
  }, [layout, collapsed]);

  useEffect(() => {
    const next = newlyFocusedCollapsedPane(
      focusedPaneId.current,
      layout,
      collapsedPanes.get(),
    );
    focusedPaneId.current = next.focusedPaneId;
    let state = pruneCollapsed(collapsedPanes.get(), layout);
    if (next.expand !== null) state = withoutPane(state, next.expand);
    collapsedPanes.set(state);
  }, [layout]);

  useLayoutEffect(() => {
    if (collapsed.size === 0) return;
    const style = document.createElement("style");
    style.dataset.bbPlugin = pluginId;
    document.head.append(style);
    const observer = new MutationObserver(apply);
    function apply() {
      style.textContent = "";
      const dom = readSplitDom(collapsed);
      stampGridRoots(dom.roots);
      style.textContent = collapsedLayoutCss(dom.grids, display);
      observer.disconnect();
      for (const root of dom.roots) {
        observer.observe(root, { childList: true });
      }
      for (const cell of dom.cells) {
        observer.observe(cell, { attributes: true });
      }
    }
    apply();
    const uninstallDrag = installBridgedDividerDrag(document);
    return () => {
      uninstallDrag();
      observer.disconnect();
      style.remove();
      stampGridRoots([]);
    };
  }, [collapsed, display, layout, pluginId]);

  useLayoutEffect(() => {
    setHosts(stripHosts(layout, collapsed));
  }, [layout, collapsed]);

  const panes = hosts.map((host) => {
    const thread =
      host.threadId === null
        ? undefined
        : threads.find((candidate) => candidate.id === host.threadId);
    return {
      host,
      title: thread?.displayTitle ?? "Thread",
      needsInput: thread?.hasPendingInteraction ?? false,
      finishedUnread: thread?.indicator === "unread-success",
      running: isThreadRunning(thread?.status),
      onRestore: () => restorePane(host.paneId, host.threadId, navigate),
    };
  });

  const container = tray ?? rail ?? bar;
  if (container !== null) {
    return createPortal(
      [...panes]
        .reverse()
        .map(
          ({ host, title, needsInput, finishedUnread, running, onRestore }) => (
            <MinimizedChip
              key={host.paneId}
              pane={host.element}
              threadId={host.threadId}
              finishedUnread={finishedUnread}
              running={running}
              title={title}
              needsInput={needsInput}
              vertical={rail !== null}
              onRestore={onRestore}
            />
          ),
        ),
      container,
    );
  }

  return (
    <>
      {panes.map(
        ({ host, title, needsInput, finishedUnread, running, onRestore }) =>
          createPortal(
            <CollapsedStrip
              pluginId={pluginId}
              pane={host.element}
              title={title}
              vertical={host.vertical}
              needsInput={needsInput}
              finishedUnread={finishedUnread}
              running={running}
              onRestore={onRestore}
            />,
            host.element,
            host.paneId,
          ),
      )}
    </>
  );
}

function focusedPaneId(): string | null {
  return latestLayout?.panes.find((pane) => pane.isFocused)?.paneId ?? null;
}

export default definePluginApp((app) => {
  app.slots.experimental_threadAction<MinimizeActionData>({
    id: "minimize-pane",
    title: "Minimize pane",
    icon: "Minus",
    group: experimental_THREAD_ACTION_GROUPS.open,
    useData: useMinimizeActionData,
    item: minimizePaneAction,
  });
  app.slots.experimental_appOverlay({
    id: "collapsed-strips",
    component: CollapsedPaneOverlay,
  });
  app.contentScripts.register({
    id: "minimized-threads",
    mount: (context) => {
      const publish = () => {
        context.experimental_setMinimizedThreadIds?.(
          minimizedThreadStore.get(),
        );
      };
      publish();
      return minimizedThreadStore.subscribe(publish);
    },
  });

  app.commands.register({
    id: "collapse-focused",
    title: "Panes: minimize focused pane",
    defaultShortcut: { key: "z", alt: true, shift: true },
    isAvailable: () => {
      const paneId = focusedPaneId();
      return (
        paneId !== null &&
        canCollapse(latestLayout, collapsedPanes.get(), paneId)
      );
    },
    run: () => {
      const paneId = focusedPaneId();
      if (paneId !== null) collapsePane(latestLayout, latestNavigate, paneId);
    },
  });

  app.commands.register({
    id: "restore-latest",
    title: "Panes: restore most recently minimized pane",
    defaultShortcut: { key: "z", meta: true, control: true },
    isAvailable: () => latestCollapsed(collapsedPanes.get()) !== null,
    run: () => {
      const paneId = latestCollapsed(collapsedPanes.get());
      if (paneId === null) return;
      const threadId =
        latestLayout?.panes.find((pane) => pane.paneId === paneId)?.threadId ??
        null;
      restorePane(paneId, threadId, latestNavigate);
    },
  });

  app.commands.register({
    id: "open-previewed-thread",
    title: "Panes: open thread shown in minimized preview",
    defaultShortcut: { key: "f", alt: true },
    isAvailable: () =>
      hasOpenPreview() && !isEditableTarget(document.activeElement),
    run: restoreOpenPreview,
  });

  app.commands.register({
    id: "expand-all",
    title: "Panes: restore minimized panes",
    isAvailable: () => collapsedPanes.get().size > 0,
    run: () => collapsedPanes.set(new Set()),
  });
});
