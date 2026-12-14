const OPEN_IN_LABEL = "Open in";
const FINDER_LABEL = "Open in Finder";
const ITEM_MARK = "data-file-link-finder";
const SUBMENU_WAIT_MS = 1500;

function labelOf(element: Element): string {
  return element.textContent?.trim() ?? "";
}

function menuItems(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="menuitem"]'));
}

export function findOpenInTrigger(menu: Element): HTMLElement | undefined {
  return menuItems(menu).find(
    (item) =>
      labelOf(item) === OPEN_IN_LABEL &&
      item.getAttribute("aria-haspopup") === "menu",
  );
}

function waitForFinderItem(signal: AbortSignal): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    const find = () =>
      menuItems(document).find(
        (item) =>
          labelOf(item) === FINDER_LABEL && !item.hasAttribute(ITEM_MARK),
      ) ?? null;
    const existing = find();
    if (existing !== null) {
      resolve(existing);
      return;
    }
    const finish = (value: HTMLElement | null) => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(value);
    };
    const observer = new MutationObserver(() => {
      const found = find();
      if (found !== null) finish(found);
    });
    const timer = setTimeout(() => finish(null), SUBMENU_WAIT_MS);
    signal.addEventListener("abort", () => finish(null), { once: true });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

export function buildFinderItem(
  trigger: HTMLElement,
  signal: AbortSignal,
): HTMLElement {
  const item = trigger.cloneNode(true) as HTMLElement;
  item.setAttribute(ITEM_MARK, "");
  for (const attribute of [
    "aria-haspopup",
    "aria-expanded",
    "aria-controls",
    "id",
    "data-state",
    "data-highlighted",
  ]) {
    item.removeAttribute(attribute);
  }
  item.removeAttribute("data-radix-collection-item");
  item.replaceChildren(
    ...Array.from(trigger.childNodes)
      .filter((node) => !(node instanceof Element && node.tagName === "svg"))
      .map((node) => node.cloneNode(true)),
  );
  const textNode = Array.from(item.childNodes).find(
    (node) => node.textContent?.trim() === OPEN_IN_LABEL,
  );
  if (textNode !== undefined) textNode.textContent = FINDER_LABEL;
  else item.textContent = FINDER_LABEL;
  item.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        code: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }),
    );
    void waitForFinderItem(signal).then((finder) => finder?.click());
  });
  item.addEventListener("pointermove", () => item.focus());
  return item;
}

export function enhanceMenu(menu: Element, signal: AbortSignal): void {
  if (menu.querySelector(`[${ITEM_MARK}]`) !== null) return;
  const trigger = findOpenInTrigger(menu);
  if (trigger === undefined) return;
  trigger.before(buildFinderItem(trigger, signal));
}

export function mountFinderItem(signal: AbortSignal): () => void {
  if (signal.aborted) return () => {};
  const scan = (root: ParentNode) => {
    for (const menu of Array.from(
      root.querySelectorAll('[role="menu"]'),
    )) {
      enhanceMenu(menu, signal);
    }
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (!(node instanceof Element)) continue;
        if (node.matches('[role="menu"]')) enhanceMenu(node, signal);
        else scan(node);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan(document);
  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    observer.disconnect();
  };
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
