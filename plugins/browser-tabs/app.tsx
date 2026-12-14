import { useEffect, useRef } from "react";
import { definePluginApp, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { BrowserRecentLinks } from "./recent-links.js";
import {
  pickOpener,
  readInlineCodeUrlClick,
  readNewTabUrlEnter,
  type UrlOpener,
} from "./intercept.js";

const openers = new Set<UrlOpener>();

export function mountNewTabUrl(signal: AbortSignal): () => void {
  if (signal.aborted) return () => {};
  const onKeyDown = (event: KeyboardEvent) => {
    const typed = readNewTabUrlEnter(event);
    if (typed === null) return;
    const opener = pickOpener(openers, typed.input);
    if (opener === null || !opener.open(typed.url)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onClick = (event: MouseEvent) => {
    const clicked = readInlineCodeUrlClick(event);
    if (clicked === null) return;
    if (clicked.external) {
      window.open(clicked.url, "_blank", "noopener,noreferrer");
    } else {
      const opener = pickOpener(openers, clicked.target);
      if (opener === null || !opener.open(clicked.url)) return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("click", onClick, true);
  };
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("click", onClick, true);
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}

export function NewTabUrlOpener() {
  const markerRef = useRef<HTMLSpanElement>(null);
  const { openUrl } = useBbNavigate();

  useEffect(() => {
    const marker = markerRef.current;
    if (marker === null) return;
    const opener: UrlOpener = { marker, open: openUrl };
    openers.add(opener);
    return () => {
      openers.delete(opener);
    };
  }, [openUrl]);

  return <span ref={markerRef} hidden />;
}

export default definePluginApp((app) => {
  app.slots.experimental_browserToolbarAction({
    id: "recent-links",
    title: "Recent links",
    component: BrowserRecentLinks,
  });
  app.contentScripts.register({
    id: "new-tab-url",
    mount: ({ signal }) => mountNewTabUrl(signal),
  });
  app.composer.customize({
    id: "new-tab-url",
    scopes: ["thread", "new-thread"],
    banners: [
      {
        id: "new-tab-url-opener",
        chrome: "bare",
        component: NewTabUrlOpener,
      },
    ],
  });
});
