import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { definePluginApp, useSdk } from "@get-bb/plugin-sdk/app";
import {
  SIDEBAR_BODY_SELECTOR,
  SIDEBAR_HEADER_SLOT_SELECTOR,
  SIDEBAR_TOP_RESERVE_ROW_SELECTOR,
} from "@thangkim/bb-host-dom";
import {
  PROVIDER_KEY,
  providerForTab,
  tabForProvider,
  type SidebarSwitchTab,
} from "./switch";

const TABS: readonly { id: SidebarSwitchTab; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "threads", label: "Threads" },
];

function useHiddenChrome(tab: SidebarSwitchTab): void {
  useEffect(() => {
    const rules = [
      `${SIDEBAR_HEADER_SLOT_SELECTOR} { display: none !important; }`,
    ];
    if (tab === "threads") {
      rules.push(
        `${SIDEBAR_TOP_RESERVE_ROW_SELECTOR} { display: none !important; }`,
      );
    }
    const style = document.createElement("style");
    style.textContent = rules.join("\n");
    document.head.append(style);
    return () => style.remove();
  }, [tab]);
}

function useSwitchHost(): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const element = document.createElement("div");
    element.className = "px-2 pt-2 pb-1";
    element.dataset.sidebarSwitch = "";
    const attach = (): boolean => {
      const row = document.querySelector<HTMLElement>(
        `${SIDEBAR_BODY_SELECTOR} ${SIDEBAR_TOP_RESERVE_ROW_SELECTOR}, ${SIDEBAR_TOP_RESERVE_ROW_SELECTOR}`,
      );
      if (row === null) return false;
      if (row.previousElementSibling !== element) row.before(element);
      setHost(element);
      return true;
    };
    const observer = new MutationObserver(() => {
      if (!element.isConnected) attach();
    });
    attach();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      element.remove();
      setHost(null);
    };
  }, []);
  return host;
}

let activeSelect: ((tab: SidebarSwitchTab) => Promise<void>) | null = null;

function SidebarSwitch() {
  const sdk = useSdk();
  const host = useSwitchHost();
  const [tab, setTab] = useState<SidebarSwitchTab>("projects");
  const [revision, setRevision] = useState(0);
  useHiddenChrome(tab);

  const refresh = useCallback(async () => {
    const { preferences } = await sdk.system.uiPreferences.list();
    const entry = preferences[PROVIDER_KEY];
    setTab(tabForProvider(entry.value));
    setRevision(entry.revision);
  }, [sdk]);

  useEffect(() => {
    void refresh().catch(() => {});
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const select = async (next: SidebarSwitchTab) => {
    if (next === tab) return;
    setTab(next);
    try {
      const result = await sdk.system.uiPreferences.set({
        key: PROVIDER_KEY,
        value: providerForTab(next),
        expectedRevision: revision,
      });
      setRevision(result.revision);
    } catch {
      await refresh().catch(() => {});
    }
  };

  const selectRef = useRef(select);
  selectRef.current = select;
  useEffect(() => {
    const run = (next: SidebarSwitchTab) => selectRef.current(next);
    activeSelect = run;
    return () => {
      if (activeSelect === run) activeSelect = null;
    };
  }, []);

  if (host === null) return null;
  return createPortal(
    <div
      role="tablist"
      aria-label="Sidebar list"
      className="flex gap-1 rounded-lg bg-state-hover p-0.5"
    >
      {TABS.map(({ id, label }) => {
        const selected = id === tab;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => void select(id)}
            className={
              selected
                ? "h-7 flex-1 rounded-md bg-background text-sm font-medium text-foreground shadow-sm"
                : "h-7 flex-1 rounded-md text-sm text-muted-foreground hover:text-foreground"
            }
          >
            {label}
          </button>
        );
      })}
    </div>,
    host,
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "sidebar-switch",
    component: SidebarSwitch,
  });
  app.commands.register({
    id: "show-projects",
    title: "Sidebar: show Projects list",
    defaultShortcut: { key: "1", alt: true },
    isAvailable: () => activeSelect !== null,
    run: () => activeSelect?.("projects"),
  });
  app.commands.register({
    id: "show-threads",
    title: "Sidebar: show Threads list",
    defaultShortcut: { key: "2", alt: true },
    isAvailable: () => activeSelect !== null,
    run: () => activeSelect?.("threads"),
  });
});
