const STOP_SELECTOR = [
  'button[aria-label="Stop and add to draft"]',
  'button[aria-label="Stop and add text"]',
].join(",");
const SEND_SELECTOR = 'button[aria-label="Send voice input"]';
const BUSY_SELECTOR = [
  'button[aria-label="Transcribing voice input"]',
  'button[aria-label="Transcribing and sending"]',
].join(",");
const START_SELECTOR = 'button[aria-label="Start voice input"]';
const FOCUSED_PANE_SELECTOR =
  '[data-split-pane-id][data-focused="true"]:not([aria-hidden="true"])';

function hasNoModifiers(event: KeyboardEvent): boolean {
  return (
    !event.altKey &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.isComposing
  );
}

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

export function isVoiceSendShortcut(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" &&
    event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.isComposing &&
    !event.repeat
  );
}

export function isVoiceEnter(event: KeyboardEvent): boolean {
  return event.key === "Enter" && hasNoModifiers(event);
}

function isUsable(button: HTMLButtonElement): boolean {
  return !button.disabled && button.getClientRects().length > 0;
}

function isVisible(button: HTMLButtonElement): boolean {
  return button.getClientRects().length > 0;
}

function firstMatch(
  root: ParentNode,
  selector: string,
  predicate: (button: HTMLButtonElement) => boolean,
) {
  return Array.from(root.querySelectorAll<HTMLButtonElement>(selector)).find(
    predicate,
  );
}

function inFocusedPaneFirst<T>(
  root: ParentNode,
  find: (scope: ParentNode) => T | undefined,
): T | undefined {
  for (const pane of root.querySelectorAll(FOCUSED_PANE_SELECTOR)) {
    const found = find(pane);
    if (found !== undefined) return found;
  }
  return find(root);
}

export function findStopButton(
  root: ParentNode = document,
): HTMLButtonElement | undefined {
  return inFocusedPaneFirst(root, (scope) =>
    firstMatch(scope, STOP_SELECTOR, isUsable),
  );
}

export function findSendButton(
  root: ParentNode = document,
): HTMLButtonElement | undefined {
  return inFocusedPaneFirst(root, (scope) =>
    firstMatch(scope, SEND_SELECTOR, isUsable),
  );
}

export function isVoiceActive(root: ParentNode = document): boolean {
  return (
    inFocusedPaneFirst(root, (scope) =>
      firstMatch(
        scope,
        `${STOP_SELECTOR},${SEND_SELECTOR},${BUSY_SELECTOR}`,
        isVisible,
      ),
    ) !== undefined
  );
}

export function findVoiceButton(
  root: ParentNode = document,
): HTMLButtonElement | undefined {
  return (
    findStopButton(root) ??
    inFocusedPaneFirst(root, (scope) =>
      firstMatch(scope, START_SELECTOR, isUsable),
    )
  );
}

export function mountVoiceShortcut(signal: AbortSignal): () => void {
  if (signal.aborted) return () => {};
  const consume = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isVoiceShortcut(event)) {
      const button = findVoiceButton();
      if (button === undefined) return;
      consume(event);
      button.click();
      return;
    }
    if (isVoiceSendShortcut(event)) {
      const send = findSendButton();
      if (send === undefined) return;
      consume(event);
      send.click();
      return;
    }
    if (isVoiceEnter(event) && isVoiceActive()) {
      consume(event);
      findStopButton()?.click();
    }
  };
  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    window.removeEventListener("keydown", onKeyDown, true);
  };
  window.addEventListener("keydown", onKeyDown, true);
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
