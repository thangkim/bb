import { useEffect } from "react";
import { useBbContext, useSidebarSplitLayout } from "@get-bb/plugin-sdk/app";
import {
  PAGE_HEADER_THREAD_TITLE_SELECTOR,
  PANE_SELECTOR,
} from "@thangkim/bb-host-dom";
import { useLatestRef } from "../components/use-latest-ref.js";
import { beginPointerThreadDrag } from "../views/tasks/move-thread.js";

interface TitleDragContext {
  threadId: string | null;
  panes: readonly { paneId: string; threadId: string | null }[] | null;
}

export function threadIdForTitle(
  title: Element,
  { threadId, panes }: TitleDragContext,
): string | null {
  const paneId = title
    .closest(PANE_SELECTOR)
    ?.getAttribute("data-split-pane-id");
  if (paneId == null || panes === null) return threadId;
  return panes.find((pane) => pane.paneId === paneId)?.threadId ?? null;
}

export function TitleDragController() {
  const { threadId } = useBbContext();
  const layout = useSidebarSplitLayout();
  const context = useLatestRef<TitleDragContext>({
    threadId,
    panes: layout?.panes ?? null,
  });

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      if (event.target.closest("[contenteditable], input, textarea")) return;
      const title = event.target.closest(PAGE_HEADER_THREAD_TITLE_SELECTOR);
      if (title === null) return;
      const target = threadIdForTitle(title, context.current);
      if (target === null) return;
      beginPointerThreadDrag(event, target, "linked", { forwardToPane: false });
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [context]);

  return null;
}
