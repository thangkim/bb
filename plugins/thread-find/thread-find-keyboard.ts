import { useEffect, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { isMac as isMacPlatform } from "@thangkim/bb-host-dom";
import {
  isFindAgainShortcut,
  resolveFindShortcutTarget,
} from "./thread-find-dom.js";
import { openThreadFind, refocusThreadFind } from "./thread-find-store.js";

export function useFindShortcut(): void {
  useEffect(() => {
    const isMac = isMacPlatform();
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = resolveFindShortcutTarget(event, document, isMac);
      if (target === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (target.kind === "find-bar") {
        refocusThreadFind();
        return;
      }
      openThreadFind(target.threadWindow, document.activeElement);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, []);
}

interface InputKeyHandlers {
  step: (direction: 1 | -1) => void;
  close: () => void;
}

export function handleFindInputKeyDown(
  event: ReactKeyboardEvent<HTMLInputElement>,
  { step, close }: InputKeyHandlers,
): void {
  if (event.nativeEvent.isComposing) return;
  if (event.key === "Enter" || isFindAgainShortcut(event)) {
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close();
  }
}
