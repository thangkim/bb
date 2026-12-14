import { requestAppAnnotationToggle } from "./app-target.js";

export function isAnnotationShortcut(event: KeyboardEvent): boolean {
  return (
    event.code === "KeyB" &&
    event.altKey &&
    event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.isComposing &&
    !event.repeat
  );
}

export function mountModalShortcut(signal: AbortSignal): () => void {
  if (signal.aborted) return () => {};
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isAnnotationShortcut(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    requestAppAnnotationToggle(event);
  };
  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    window.removeEventListener("keydown", onKeyDown, true);
  };
  window.addEventListener("keydown", onKeyDown, true);
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
