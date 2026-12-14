// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { findVoiceButton, mountVoiceShortcut } from "./voice-shortcut";

function addButton(label: string, disabled = false): HTMLButtonElement {
  const button = document.createElement("button");
  button.setAttribute("aria-label", label);
  button.disabled = disabled;
  button.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as never;
  document.body.append(button);
  return button;
}

function press(init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("voice shortcut", () => {
  it("clicks the start button on Alt+R", () => {
    const start = addButton("Start voice input");
    const onClick = vi.fn();
    start.addEventListener("click", onClick);
    const controller = new AbortController();
    mountVoiceShortcut(controller.signal);
    const event = press({ code: "KeyR", altKey: true });
    expect(onClick).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
    controller.abort();
  });

  it("prefers the stop button while recording", () => {
    addButton("Start voice input");
    const stop = addButton("Stop and add text");
    expect(findVoiceButton()).toBe(stop);
  });

  it("starts voice input in the focused pane, not the first pane", () => {
    const pane = (focused: boolean) => {
      const el = document.createElement("div");
      el.setAttribute("data-split-pane-id", focused ? "b" : "a");
      el.setAttribute("data-focused", focused ? "true" : "false");
      document.body.append(el);
      return el;
    };
    const first = pane(false);
    const second = pane(true);
    const other = addButton("Start voice input");
    first.append(other);
    const mine = addButton("Start voice input");
    second.append(mine);
    expect(findVoiceButton()).toBe(mine);
  });

  it("ignores disabled buttons, other keys and extra modifiers", () => {
    const start = addButton("Start voice input", true);
    const onClick = vi.fn();
    start.addEventListener("click", onClick);
    const controller = new AbortController();
    mountVoiceShortcut(controller.signal);
    press({ code: "KeyR", altKey: true });
    start.disabled = false;
    press({ code: "KeyR", altKey: true, shiftKey: true });
    press({ code: "KeyR", altKey: true, metaKey: true });
    press({ code: "KeyE", altKey: true });
    expect(onClick).not.toHaveBeenCalled();
    controller.abort();
  });

  it("sends on Cmd+R while recording and ignores it otherwise", () => {
    const onReload = vi.fn();
    const controller = new AbortController();
    mountVoiceShortcut(controller.signal);
    document.body.addEventListener("keydown", onReload);
    expect(press({ code: "KeyR", metaKey: true }).defaultPrevented).toBe(false);
    const send = addButton("Send voice input");
    const onClick = vi.fn();
    send.addEventListener("click", onClick);
    const event = press({ code: "KeyR", metaKey: true });
    expect(onClick).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
    controller.abort();
  });

  it("stops recording on Enter and swallows it", () => {
    const stop = addButton("Stop and add to draft");
    const onClick = vi.fn();
    stop.addEventListener("click", onClick);
    const controller = new AbortController();
    mountVoiceShortcut(controller.signal);
    const event = press({ key: "Enter" });
    expect(onClick).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
    controller.abort();
  });

  it("leaves Enter alone when not recording", () => {
    addButton("Start voice input");
    const controller = new AbortController();
    mountVoiceShortcut(controller.signal);
    expect(press({ key: "Enter" }).defaultPrevented).toBe(false);
    controller.abort();
  });
});
