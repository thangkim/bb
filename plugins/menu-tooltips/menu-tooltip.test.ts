// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountMenuTooltips, placeTooltip } from "./menu-tooltip.js";

const viewport = { width: 1000, height: 800 };
const size = { width: 200, height: 40 };

describe("placeTooltip", () => {
  it("opens to the right of the menu when there is room", () => {
    const menu = { left: 100, right: 400, top: 300, bottom: 500 };
    const row = { left: 100, right: 400, top: 350, bottom: 370 };
    expect(placeTooltip(menu, row, size, viewport)).toEqual({
      left: 408,
      top: 350,
    });
  });

  it("flips to the left of the menu when the right side is full", () => {
    const menu = { left: 600, right: 950, top: 300, bottom: 500 };
    const row = { left: 600, right: 950, top: 350, bottom: 370 };
    expect(placeTooltip(menu, row, size, viewport).left).toBe(392);
  });

  it("goes above the menu when neither side fits", () => {
    const menu = { left: 20, right: 980, top: 300, bottom: 500 };
    const row = { left: 20, right: 980, top: 350, bottom: 370 };
    expect(placeTooltip(menu, row, size, viewport)).toEqual({
      left: 20,
      top: 252,
    });
  });
});

describe("mountMenuTooltips", () => {
  const mounted: AbortController[] = [];
  afterEach(() => {
    for (const controller of mounted.splice(0)) controller.abort();
    document.body.innerHTML = "";
    document.head.innerHTML = "";
    vi.useRealTimers();
  });

  function setup() {
    document.body.innerHTML = `<div class="@container/mention-menu"><button title="Full description">row</button></div><button title="outside">x</button>`;
    const controller = new AbortController();
    mounted.push(controller);
    mountMenuTooltips(controller.signal);
    return controller;
  }

  it("shows the full description after a hover and swaps out the native title", () => {
    vi.useFakeTimers();
    setup();
    const row = document.querySelector<HTMLElement>(
      ".\\@container\\/mention-menu button",
    )!;
    row.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(row.hasAttribute("title")).toBe(false);
    vi.advanceTimersByTime(200);
    expect(document.querySelector("[role=tooltip]")?.textContent).toBe(
      "Full description",
    );
    row.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    expect(document.querySelector("[role=tooltip]")).toBeNull();
    expect(row.getAttribute("title")).toBe("Full description");
  });

  it("ignores buttons outside the menu", () => {
    vi.useFakeTimers();
    setup();
    const outside = document.body.lastElementChild as HTMLElement;
    outside.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(200);
    expect(document.querySelector("[role=tooltip]")).toBeNull();
    expect(outside.getAttribute("title")).toBe("outside");
  });

  it("removes its style and tooltip on abort", () => {
    vi.useFakeTimers();
    const controller = setup();
    const row = document.querySelector<HTMLElement>(
      ".\\@container\\/mention-menu button",
    )!;
    row.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(200);
    controller.abort();
    expect(document.querySelector("[role=tooltip]")).toBeNull();
    expect(document.getElementById("menu-tooltips-style")).toBeNull();
    expect(row.getAttribute("title")).toBe("Full description");
  });
});
