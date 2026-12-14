const STOP_SELECTOR = 'button[aria-label="Stop and add text"]';
const START_SELECTOR = 'button[aria-label="Start voice input"]';
const FOCUSED_PANE_SELECTOR =
  '[data-split-pane-id][data-focused="true"]:not([aria-hidden="true"])';

export function isVoiceShortcut(event: KeyboardEvent): boolean {
  return (
    event.code === "KeyR" &&
    event.altKey &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.isComposing &&
    !event.repeat
  );
}

function isUsable(button: HTMLButtonElement): boolean {
  return !button.disabled && button.getClientRects().length > 0;
}

function firstUsable(root: ParentNode, selector: string) {
  return Array.from(root.querySelectorAll<HTMLButtonElement>(selector)).find(
    isUsable,
  );
}

export function findVoiceButton(
  root: ParentNode = document,
): HTMLButtonElement | undefined {
  const recording = firstUsable(root, STOP_SELECTOR);
  if (recording !== undefined) return recording;
  for (const pane of root.querySelectorAll(FOCUSED_PANE_SELECTOR)) {
    const inPane = firstUsable(pane, START_SELECTOR);
    if (inPane !== undefined) return inPane;
  }
  return firstUsable(root, START_SELECTOR);
}

export function mountVoiceShortcut(signal: AbortSignal): () => void {
  if (signal.aborted) return () => {};
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isVoiceShortcut(event)) return;
    const button = findVoiceButton();
    if (button === undefined) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    button.click();
  };
  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    window.removeEventListener("keydown", onKeyDown, true);
  };
  window.addEventListener("keydown", onKeyDown, true);
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
