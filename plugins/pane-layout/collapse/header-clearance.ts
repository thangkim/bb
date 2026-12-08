import {
  BROWSER_VIEW_BOUNDS_SYNC_EVENT,
  SIDEBAR_INSET_SELECTOR,
} from "@thangkim/bb-host-dom";
import { subscribeBodyMutations } from "../body-mutations";

export const HEADER_CONTENT_ROW_SELECTOR =
  '[data-testid="app-page-header-content-row"]';
const CHIP_GAP = 16;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function headerClearance(
  chips: Box | null,
  row: Box,
  basePadding: number,
): number | null {
  if (chips === null) return null;
  if (row.bottom <= chips.top || row.top >= chips.bottom) return null;
  if (row.left >= chips.right || row.right <= chips.left) return null;
  const needed = chips.right + CHIP_GAP - row.left;
  return needed > basePadding ? needed : null;
}

export function titleBarReserveOwner(traySelector: string): string {
  return `body:has(${traySelector} > *) ${SIDEBAR_INSET_SELECTOR}`;
}

export function titleBarReserveCss(traySelector: string): string {
  const owner = titleBarReserveOwner(traySelector);
  return [
    `${owner} { padding-top: var(--bb-window-title-bar-height) !important; }`,
    `${owner}::after { display: none !important; }`,
  ].join("\n");
}

function chipsBox(tray: HTMLElement): Box | null {
  const rects = [...tray.children]
    .map((chip) => chip.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((rect) => rect.left)),
    top: Math.min(...rects.map((rect) => rect.top)),
    right: Math.max(...rects.map((rect) => rect.right)),
    bottom: Math.max(...rects.map((rect) => rect.bottom)),
  };
}

export function installHeaderClearance(tray: HTMLElement): () => void {
  const touched = new Set<HTMLElement>();
  const basePadding = new WeakMap<HTMLElement, number>();
  let frame = 0;
  let reserved = tray.children.length > 0;

  function measure() {
    frame = 0;
    if (reserved !== tray.children.length > 0) {
      reserved = !reserved;
      window.dispatchEvent(new Event(BROWSER_VIEW_BOUNDS_SYNC_EVENT));
    }
    for (const chip of tray.children) resizeObserver.observe(chip);
    const chips = chipsBox(tray);
    const rows = new Set(
      document.querySelectorAll<HTMLElement>(HEADER_CONTENT_ROW_SELECTOR),
    );
    for (const row of touched) {
      if (rows.has(row)) continue;
      row.style.removeProperty("padding-left");
      touched.delete(row);
    }
    for (const row of rows) {
      resizeObserver.observe(row);
      if (!touched.has(row)) {
        const padding = parseFloat(getComputedStyle(row).paddingLeft);
        basePadding.set(row, Number.isFinite(padding) ? padding : 0);
      }
      const clearance = headerClearance(
        chips,
        row.getBoundingClientRect(),
        basePadding.get(row) ?? 0,
      );
      if (clearance === null) {
        row.style.removeProperty("padding-left");
        touched.delete(row);
      } else {
        row.style.paddingLeft = `${clearance}px`;
        touched.add(row);
      }
    }
  }

  function schedule() {
    if (frame === 0) frame = requestAnimationFrame(measure);
  }

  const resizeObserver = new ResizeObserver(schedule);
  resizeObserver.observe(tray);
  const unsubscribe = subscribeBodyMutations(schedule);
  window.addEventListener("resize", schedule);
  measure();

  return () => {
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    unsubscribe();
    window.removeEventListener("resize", schedule);
    for (const row of touched) row.style.removeProperty("padding-left");
    touched.clear();
  };
}
