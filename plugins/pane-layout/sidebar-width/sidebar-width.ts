import {
  BROWSER_VIEW_BOUNDS_SYNC_EVENT as BOUNDS_SYNC_EVENT,
  SIDEBAR_RESIZE_HANDLE_SELECTOR,
} from "@thangkim/bb-host-dom";

export const SIDEBAR_WIDTH_STORAGE_KEY = "bb-pane-layout:sidebar-width";
export const MIN_SIDEBAR_WIDTH_PX = 260;
export const MAX_SIDEBAR_WIDTH_PX = 1200;
const STYLE_ID = "bb-pane-layout-sidebar-width";
const RESIZING_CLASS = "sidebar-resizing";
const PANEL_SELECTOR = '[data-sidebar="panel"]';
const RAIL_PANEL_SELECTOR =
  '[data-sidebar="panel"][style*="--sidebar-rail-width"]';
const COLLAPSIBLE_CONTENT_SELECTOR = '[data-sidebar="collapsible-body"] > div';

export function clampSidebarWidth(width: number): number {
  return Math.round(
    Math.min(MAX_SIDEBAR_WIDTH_PX, Math.max(MIN_SIDEBAR_WIDTH_PX, width)),
  );
}

export function parseSidebarWidth(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const width = Number(raw);
  return Number.isFinite(width) ? clampSidebarWidth(width) : null;
}

export function sidebarWidthCss(width: number): string {
  return [
    `[data-sidebar="gap"], [data-sidebar="panel"] { --sidebar-width: ${width}px !important; }`,
    `${RAIL_PANEL_SELECTOR} ${COLLAPSIBLE_CONTENT_SELECTOR} { width: calc(${width}px - var(--sidebar-rail-width)) !important; }`,
  ].join("\n");
}

function readStoredWidth(): number | null {
  try {
    return parseSidebarWidth(
      window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY),
    );
  } catch {
    return null;
  }
}

function storeWidth(width: number): void {
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
  } catch {}
}

function currentWidth(handle: Element): number | null {
  const panel = handle.closest(PANEL_SELECTOR);
  if (panel === null) return null;
  const width = panel.getBoundingClientRect().width;
  return width > 0 ? width : null;
}

export function installSidebarWidth(): () => void {
  const style = document.createElement("style");
  style.id = STYLE_ID;
  document.head.append(style);

  let width = readStoredWidth();
  let drag: { startX: number; startWidth: number } | null = null;
  let frame = 0;

  function apply() {
    frame = 0;
    style.textContent = width === null ? "" : sidebarWidthCss(width);
    window.dispatchEvent(new Event(BOUNDS_SYNC_EVENT));
  }

  function schedule() {
    if (frame === 0) frame = requestAnimationFrame(apply);
  }

  function onMouseMove(event: MouseEvent) {
    if (drag === null) return;
    width = clampSidebarWidth(drag.startWidth + event.clientX - drag.startX);
    schedule();
  }

  function finish() {
    if (drag === null) return;
    drag = null;
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", finish);
    window.removeEventListener("blur", finish);
    window.removeEventListener("keydown", onKeyDown);
    document.body.classList.remove(RESIZING_CLASS);
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    cancelAnimationFrame(frame);
    apply();
    if (width !== null) storeWidth(width);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") finish();
  }

  function onMouseDown(event: MouseEvent) {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    const handle = event.target.closest(SIDEBAR_RESIZE_HANDLE_SELECTOR);
    if (handle === null) return;
    const startWidth = width ?? currentWidth(handle);
    if (startWidth === null) return;
    event.preventDefault();
    event.stopPropagation();
    drag = { startX: event.clientX, startWidth };
    document.body.classList.add(RESIZING_CLASS);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", finish);
    window.addEventListener("blur", finish);
    window.addEventListener("keydown", onKeyDown);
  }

  window.addEventListener("mousedown", onMouseDown, true);
  apply();

  return () => {
    finish();
    window.removeEventListener("mousedown", onMouseDown, true);
    cancelAnimationFrame(frame);
    style.remove();
    window.dispatchEvent(new Event(BOUNDS_SYNC_EVENT));
  };
}
