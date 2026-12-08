// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_SIDEBAR_WIDTH_PX,
  MIN_SIDEBAR_WIDTH_PX,
  SIDEBAR_WIDTH_STORAGE_KEY,
  installSidebarWidth,
  parseSidebarWidth,
  sidebarWidthCss,
} from "./sidebar-width";

function renderSidebar(width: number) {
  document.body.innerHTML = `
    <div data-sidebar="gap"></div>
    <div data-sidebar="panel">
      <div data-testid="app-sidebar-resize-handle"></div>
    </div>`;
  const panel = document.querySelector<HTMLElement>('[data-sidebar="panel"]')!;
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({
    width,
  } as DOMRect);
  return document.querySelector<HTMLElement>(
    '[data-testid="app-sidebar-resize-handle"]',
  )!;
}

function styleText(): string {
  return (
    document.getElementById("bb-pane-layout-sidebar-width")?.textContent ?? ""
  );
}

let frames: FrameRequestCallback[] = [];

function mouse(target: EventTarget, type: string, clientX: number) {
  target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, clientX }),
  );
  const pending = frames;
  frames = [];
  for (const callback of pending) callback(0);
}

describe("parseSidebarWidth", () => {
  it("clamps stored widths and rejects junk", () => {
    expect(parseSidebarWidth("600.4")).toBe(600);
    expect(parseSidebarWidth("9000")).toBe(MAX_SIDEBAR_WIDTH_PX);
    expect(parseSidebarWidth("10")).toBe(MIN_SIDEBAR_WIDTH_PX);
    expect(parseSidebarWidth("wide")).toBeNull();
    expect(parseSidebarWidth("")).toBeNull();
    expect(parseSidebarWidth(null)).toBeNull();
  });
});

describe("sidebarWidthCss", () => {
  it("widens the rail sidebar's fixed-width content along with the panel", () => {
    document.body.innerHTML = `
      <div data-sidebar="panel" style="--sidebar-width: 460px; --sidebar-rail-width: 49px">
        <div data-sidebar="collapsible-body"><div style="width: calc(460px - 49px)"></div></div>
      </div>
      <div data-sidebar="panel" style="--sidebar-width: 460px">
        <div data-sidebar="collapsible-body"><div style="width: 100%"></div></div>
      </div>`;
    const contentRule = sidebarWidthCss(720)
      .split("\n")
      .find((rule) => rule.includes("collapsible-body"))!;
    const selector = contentRule.slice(0, contentRule.indexOf("{")).trim();
    const [rail, plain] = document.querySelectorAll<HTMLElement>(
      '[data-sidebar="collapsible-body"] > div',
    );
    expect(rail!.matches(selector)).toBe(true);
    expect(plain!.matches(selector)).toBe(false);
    expect(contentRule).toContain(
      "width: calc(720px - var(--sidebar-rail-width)) !important",
    );
  });
});

describe("installSidebarWidth", () => {
  let uninstall: () => void = () => {};

  beforeEach(() => {
    window.localStorage.clear();
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });

  afterEach(() => {
    uninstall();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("leaves core width alone until the first drag", () => {
    renderSidebar(320);
    uninstall = installSidebarWidth();
    expect(styleText()).toBe("");
  });

  it("drags past core's 460px cap, hides the drag from core, and stores the width", () => {
    const handle = renderSidebar(460);
    const coreHandler = vi.fn();
    document.body.addEventListener("mousedown", coreHandler);
    uninstall = installSidebarWidth();

    mouse(handle, "mousedown", 460);
    expect(coreHandler).not.toHaveBeenCalled();
    expect(document.body.classList.contains("sidebar-resizing")).toBe(true);

    mouse(window, "mousemove", 660);
    expect(styleText()).toContain("--sidebar-width: 660px !important");

    mouse(window, "mousemove", 2000);
    expect(styleText()).toContain(`--sidebar-width: ${MAX_SIDEBAR_WIDTH_PX}px`);

    mouse(window, "mouseup", 2000);
    expect(document.body.classList.contains("sidebar-resizing")).toBe(false);
    expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe(
      String(MAX_SIDEBAR_WIDTH_PX),
    );

    mouse(window, "mousemove", 300);
    expect(styleText()).toContain(`--sidebar-width: ${MAX_SIDEBAR_WIDTH_PX}px`);
  });

  it("restores the stored width and removes it on uninstall", () => {
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, "600");
    renderSidebar(320);
    uninstall = installSidebarWidth();
    expect(styleText()).toContain("--sidebar-width: 600px");

    uninstall();
    uninstall = () => {};
    expect(document.getElementById("bb-pane-layout-sidebar-width")).toBeNull();
  });

  it("ignores presses outside the resize handle", () => {
    renderSidebar(320);
    const coreHandler = vi.fn();
    document.body.addEventListener("mousedown", coreHandler);
    uninstall = installSidebarWidth();
    mouse(document.querySelector('[data-sidebar="gap"]')!, "mousedown", 100);
    expect(coreHandler).toHaveBeenCalledTimes(1);
  });
});
