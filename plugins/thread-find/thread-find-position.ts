import { useLayoutEffect, useState } from "react";
import { closeThreadFind } from "./thread-find-store.js";

const BAR_TOP_INSET_PX = 8;
const BAR_RIGHT_INSET_PX = 12;

export interface BarPosition {
  top: number;
  right: number;
}

export function useBarPosition(threadWindow: HTMLElement): BarPosition | null {
  const [position, setPosition] = useState<BarPosition | null>(null);
  useLayoutEffect(() => {
    const update = () => {
      if (!threadWindow.isConnected) {
        closeThreadFind();
        return;
      }
      const rect = threadWindow.getBoundingClientRect();
      const top = rect.top + BAR_TOP_INSET_PX;
      const right = window.innerWidth - rect.right + BAR_RIGHT_INSET_PX;
      setPosition((previous) =>
        previous?.top === top && previous.right === right
          ? previous
          : { top, right },
      );
    };
    update();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(threadWindow);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [threadWindow]);
  return position;
}
