import { MENTION_MENU_SELECTOR } from "@thangkim/bb-host-dom";

const MENU_SELECTOR = MENTION_MENU_SELECTOR;
const ROW_SELECTOR = "button[title], button[data-menu-tooltip]";
const STYLE_ID = "menu-tooltips-style";
const TOOLTIP_CLASS = "menu-tooltips-tooltip";
const STASH_ATTRIBUTE = "data-menu-tooltip";
const SHOW_DELAY_MS = 150;
const GAP_PX = 8;
const EDGE_PX = 8;

const STYLE_TEXT = `
.${TOOLTIP_CLASS} {
  position: fixed;
  z-index: 2147483000;
  max-width: min(24rem, calc(100vw - 16px));
  padding: 6px 12px;
  border-radius: 6px;
  background: var(--primary, #222);
  color: var(--primary-foreground, #fff);
  font-size: 12px;
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  pointer-events: none;
}
`;

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Placement {
  left: number;
  top: number;
}

export function placeTooltip(
  menu: Rect,
  row: Rect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): Placement {
  const fitsRight =
    menu.right + GAP_PX + size.width <= viewport.width - EDGE_PX;
  const fitsLeft = menu.left - GAP_PX - size.width >= EDGE_PX;
  let left: number;
  if (fitsRight) {
    left = menu.right + GAP_PX;
  } else if (fitsLeft) {
    left = menu.left - GAP_PX - size.width;
  } else {
    left = Math.max(
      EDGE_PX,
      Math.min(menu.left, viewport.width - EDGE_PX - size.width),
    );
  }
  const preferredTop =
    fitsRight || fitsLeft ? row.top : menu.top - GAP_PX - size.height;
  const top = Math.max(
    EDGE_PX,
    Math.min(preferredTop, viewport.height - EDGE_PX - size.height),
  );
  return { left, top };
}

export function mountMenuTooltips(signal: AbortSignal): () => void {
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLE_TEXT;
  document.head.append(style);

  let tooltip: HTMLDivElement | null = null;
  let activeRow: HTMLElement | null = null;
  let timer: number | null = null;

  const restoreTitle = (row: HTMLElement) => {
    const text = row.getAttribute(STASH_ATTRIBUTE);
    if (text === null) return;
    row.removeAttribute(STASH_ATTRIBUTE);
    if (!row.hasAttribute("title")) row.setAttribute("title", text);
  };

  const hide = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    tooltip?.remove();
    tooltip = null;
    if (activeRow !== null) {
      restoreTitle(activeRow);
      activeRow = null;
    }
  };

  const show = (row: HTMLElement, menu: HTMLElement, text: string) => {
    const node = document.createElement("div");
    node.className = TOOLTIP_CLASS;
    node.setAttribute("role", "tooltip");
    node.textContent = text;
    node.style.visibility = "hidden";
    document.body.append(node);
    const size = node.getBoundingClientRect();
    const placement = placeTooltip(
      menu.getBoundingClientRect(),
      row.getBoundingClientRect(),
      { width: size.width, height: size.height },
      { width: window.innerWidth, height: window.innerHeight },
    );
    node.style.left = `${placement.left}px`;
    node.style.top = `${placement.top}px`;
    node.style.visibility = "visible";
    tooltip = node;
  };

  const onOver = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const row = event.target.closest<HTMLElement>(ROW_SELECTOR);
    if (row === null || row === activeRow) return;
    const menu = row.closest<HTMLElement>(MENU_SELECTOR);
    if (menu === null) return;
    hide();
    const text = row.getAttribute("title") ?? row.getAttribute(STASH_ATTRIBUTE);
    if (text === null || text.trim() === "") return;
    row.setAttribute(STASH_ATTRIBUTE, text);
    row.removeAttribute("title");
    activeRow = row;
    timer = window.setTimeout(() => {
      timer = null;
      if (activeRow === row && row.isConnected) show(row, menu, text);
    }, SHOW_DELAY_MS);
  };

  const onOut = (event: MouseEvent) => {
    if (activeRow === null) return;
    const next = event.relatedTarget;
    if (next instanceof Node && activeRow.contains(next)) return;
    hide();
  };

  document.addEventListener("mouseover", onOver, true);
  document.addEventListener("mouseout", onOut, true);
  document.addEventListener("mousedown", hide, true);
  document.addEventListener("keydown", hide, true);

  const dispose = () => {
    document.removeEventListener("mouseover", onOver, true);
    document.removeEventListener("mouseout", onOut, true);
    document.removeEventListener("mousedown", hide, true);
    document.removeEventListener("keydown", hide, true);
    hide();
    style.remove();
  };
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
