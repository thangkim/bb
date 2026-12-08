// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  headerClearance,
  installHeaderClearance,
  titleBarReserveCss,
  titleBarReserveOwner,
} from "./header-clearance";

function box(left: number, top: number, right: number, bottom: number) {
  return { left, top, right, bottom };
}

describe("headerClearance", () => {
  const chips = box(180, 10, 460, 34);

  it("pushes a header row that starts under the chips past them", () => {
    expect(headerClearance(chips, box(170, 0, 1200, 44), 16)).toBe(
      460 + 16 - 170,
    );
  });

  it("leaves a header row that starts right of the chips alone", () => {
    expect(headerClearance(chips, box(600, 0, 1200, 44), 16)).toBeNull();
  });

  it("leaves header rows below the title bar alone", () => {
    expect(headerClearance(chips, box(170, 50, 1200, 94), 16)).toBeNull();
  });

  it("keeps the row's own padding when it already clears the chips", () => {
    expect(headerClearance(chips, box(170, 0, 1200, 44), 400)).toBeNull();
  });

  it("does nothing when no chips are showing", () => {
    expect(headerClearance(null, box(170, 0, 1200, 44), 16)).toBeNull();
  });
});

describe("titleBarReserveCss", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("reserves the title bar for chips only while chips are showing", () => {
    const tray = document.createElement("div");
    tray.setAttribute("data-pane-collapse-tray", "");
    const inset = document.createElement("main");
    inset.dataset.sidebar = "inset";
    document.body.append(tray, inset);
    const owner = titleBarReserveOwner("[data-pane-collapse-tray]");

    expect(inset.matches(owner)).toBe(false);
    tray.append(document.createElement("button"));
    expect(inset.matches(owner)).toBe(true);
    const css = titleBarReserveCss("[data-pane-collapse-tray]");
    expect(css).toContain(
      `${owner} { padding-top: var(--bb-window-title-bar-height) !important; }`,
    );
    expect(css).toContain(`${owner}::after { display: none !important; }`);
  });
});

describe("installHeaderClearance", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("re-measures when a header row moves under the chips without a DOM change", () => {
    let onResize: () => void = () => {};
    const observed = new Set<Element>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          onResize = callback;
        }
        observe(element: Element) {
          observed.add(element);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
      callback();
      return 1;
    });
    const tray = document.createElement("div");
    tray.append(document.createElement("button"));
    const row = document.createElement("div");
    row.dataset.testid = "app-page-header-content-row";
    document.body.append(tray, row);
    let rowLeft = 337;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const [left, right, bottom] =
          this === row ? [rowLeft, 1575, 44] : [186, 264, 36];
        return {
          left,
          top: 0,
          right,
          bottom,
          width: right - left,
          height: bottom,
        } as DOMRect;
      },
    );

    const uninstall = installHeaderClearance(tray);
    expect(row.style.paddingLeft).toBe("");
    expect(observed.has(row)).toBe(true);

    rowLeft = 66;
    onResize();
    expect(row.style.paddingLeft).toBe("214px");

    uninstall();
    expect(row.style.paddingLeft).toBe("");
  });

  it("asks bb to re-sync browser views when the first chip appears or the last one leaves", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
      callback();
      return 0;
    });
    const syncs = vi.fn();
    window.addEventListener("bb:browser-view-bounds-sync", syncs);
    const tray = document.createElement("div");
    document.body.append(tray);

    const uninstall = installHeaderClearance(tray);
    expect(syncs).not.toHaveBeenCalled();
    const chip = document.createElement("button");
    tray.append(chip);
    window.dispatchEvent(new Event("resize"));
    expect(syncs).toHaveBeenCalledTimes(1);
    tray.append(document.createElement("button"));
    window.dispatchEvent(new Event("resize"));
    expect(syncs).toHaveBeenCalledTimes(1);
    tray.replaceChildren();
    window.dispatchEvent(new Event("resize"));
    expect(syncs).toHaveBeenCalledTimes(2);

    uninstall();
    window.removeEventListener("bb:browser-view-bounds-sync", syncs);
  });
});
