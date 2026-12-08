// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { KEYBOARD_SETTINGS_PATH, openKeyboardSettings } from "./keyboard-settings";

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe("openKeyboardSettings", () => {
  it("pushes the keyboard settings path and notifies the router", () => {
    const popstate = vi.fn();
    window.addEventListener("popstate", popstate);
    openKeyboardSettings();
    window.removeEventListener("popstate", popstate);
    expect(window.location.pathname).toBe(KEYBOARD_SETTINGS_PATH);
    expect(popstate).toHaveBeenCalledOnce();
  });

  it("does nothing when the page is already open", () => {
    window.history.replaceState(null, "", KEYBOARD_SETTINGS_PATH);
    const push = vi.spyOn(window.history, "pushState");
    openKeyboardSettings();
    expect(push).not.toHaveBeenCalled();
  });
});
