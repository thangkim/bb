/// <reference types="vitest/jsdom" />

if (typeof window !== "undefined" && typeof jsdom !== "undefined") {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: jsdom.window.localStorage,
  });
}
