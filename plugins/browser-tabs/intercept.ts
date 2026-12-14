import { NEW_TAB_INPUT_SELECTOR } from "@thangkim/bb-host-dom";
import { depthOfCommonAncestor } from "./host-dom.js";
import { parseTypedUrl } from "./url.js";

export interface UrlOpener {
  marker: Element;
  open: (url: string) => boolean;
}

export function pickOpener(
  openers: Iterable<UrlOpener>,
  input: Node,
): UrlOpener | null {
  let best: UrlOpener | null = null;
  let bestDepth = -1;
  for (const opener of openers) {
    const depth = depthOfCommonAncestor(opener.marker, input);
    if (depth > bestDepth) {
      best = opener;
      bestDepth = depth;
    }
  }
  return best;
}

export function readNewTabUrlEnter(event: KeyboardEvent): {
  input: HTMLInputElement;
  url: string;
} | null {
  if (event.key !== "Enter" || event.isComposing || event.defaultPrevented) {
    return null;
  }
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
    return null;
  }
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return null;
  if (!input.matches(NEW_TAB_INPUT_SELECTOR)) return null;
  const url = parseTypedUrl(input.value);
  return url === null ? null : { input, url };
}

const CODE_URL_PATTERN = /^https?:\/\/\S+$/i;

export function readInlineCodeUrlClick(event: MouseEvent): {
  url: string;
  external: boolean;
  target: Element;
} | null {
  if (event.button !== 0 || event.defaultPrevented) return null;
  if (event.altKey || event.shiftKey) return null;
  const target = event.target;
  if (!(target instanceof Element)) return null;
  const code = target.closest("code");
  if (code === null || code.closest("pre, a, button, input, textarea") !== null)
    return null;
  if (window.getSelection()?.toString() !== "") return null;
  const text = code.textContent?.trim() ?? "";
  if (!CODE_URL_PATTERN.test(text)) return null;
  const url = parseTypedUrl(text);
  if (url === null) return null;
  return { url, external: event.metaKey || event.ctrlKey, target: code };
}
