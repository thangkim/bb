export const KEYBOARD_SETTINGS_PATH = "/settings/keyboard";

export function openKeyboardSettings(): void {
  if (window.location.pathname === KEYBOARD_SETTINGS_PATH) return;
  window.history.pushState(window.history.state, "", KEYBOARD_SETTINGS_PATH);
  window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
}
