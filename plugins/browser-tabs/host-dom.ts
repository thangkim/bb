export const BROWSER_ROOT_SELECTOR = "[data-app-browser]";
export const ADDRESS_INPUT_SELECTOR =
  'input[aria-label^="Address and search bar"]';
export const NEW_TAB_INPUT_SELECTOR =
  '[data-panel-new-tab-page] input[role="combobox"]';

export function browserContentArea(root: Element): HTMLElement | null {
  const content = root.lastElementChild;
  if (!(content instanceof HTMLElement)) return null;
  if (content.querySelector(ADDRESS_INPUT_SELECTOR) !== null) return null;
  return content;
}

export function depthOfCommonAncestor(a: Node, b: Node): number {
  const ancestors = new Set<Node>();
  for (let node: Node | null = a; node !== null; node = node.parentNode) {
    ancestors.add(node);
  }
  for (let node: Node | null = b; node !== null; node = node.parentNode) {
    if (!ancestors.has(node)) continue;
    let depth = 0;
    for (let up = node.parentNode; up !== null; up = up.parentNode) depth += 1;
    return depth;
  }
  return -1;
}
