// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { PAGE_EVENT_NAME, PAGE_GLOBAL_KEY } from "./agentation.js";
import {
  BRIDGE_EXPRESSION,
  STATE_EXPRESSION,
  UNMOUNT_EXPRESSION,
  buildMountExpression,
} from "./page-script.js";

const FAKE_AGENTATION = `"use client";
"use strict";
const React = require("react");
const { jsx } = require("react/jsx-runtime");
exports.loadAnnotations = (pathname) =>
  pathname === "/seeded" ? [{ id: "a" }, { id: "b" }] : [];
exports.Agentation = (props) =>
  jsx("div", {
    id: "fake-agentation",
    children: [
      jsx("button", { id: "add", onClick: () => props.onAnnotationAdd({}) }),
      jsx("button", { id: "send", onClick: () => props.onSubmit("## Feedback", [{}, {}]) }),
    ],
  });
`;

const run = (expression: string): Promise<unknown> =>
  (0, eval)(expression) as Promise<unknown>;

let listeners = new AbortController();

function messages(): Array<Record<string, unknown>> {
  const received: Array<Record<string, unknown>> = [];
  window.addEventListener(
    PAGE_EVENT_NAME,
    (event) => {
      received.push(JSON.parse((event as CustomEvent<string>).detail));
    },
    { signal: listeners.signal },
  );
  return received;
}

async function until(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for the page to update");
}

afterEach(async () => {
  listeners.abort();
  listeners = new AbortController();
  await run(UNMOUNT_EXPRESSION);
  window.history.replaceState(null, "", "/");
  document.body.innerHTML = "";
});

describe("agentation page script", () => {
  it("mounts the bundled Agentation with its own React copy", async () => {
    const state = await run(buildMountExpression(FAKE_AGENTATION, "3.1.2"));
    expect(state).toEqual({ version: "3.1.2", count: 0 });
    await until(() => document.getElementById("fake-agentation") !== null);
    expect(await run(STATE_EXPRESSION)).toEqual({ version: "3.1.2", count: 0 });
  });

  it("is idempotent for one version and swaps when the version changes", async () => {
    await run(buildMountExpression(FAKE_AGENTATION, "3.1.2"));
    await until(() => document.getElementById("fake-agentation") !== null);
    await run(buildMountExpression(FAKE_AGENTATION, "3.1.2"));
    expect(document.querySelectorAll("[data-bb-agentation-root]")).toHaveLength(
      1,
    );

    await run(buildMountExpression(FAKE_AGENTATION, "3.2.0"));
    await until(() => document.getElementById("fake-agentation") !== null);
    expect(document.querySelectorAll("[data-bb-agentation-root]")).toHaveLength(
      1,
    );
    expect(await run(STATE_EXPRESSION)).toMatchObject({ version: "3.2.0" });
  });

  it("starts from the annotations already saved for the page", async () => {
    window.history.replaceState(null, "", "/seeded");
    expect(await run(buildMountExpression(FAKE_AGENTATION, "3.1.2"))).toEqual({
      version: "3.1.2",
      count: 2,
    });
  });

  it("reports counts and submitted feedback as page events", async () => {
    const received = messages();
    await run(buildMountExpression(FAKE_AGENTATION, "3.1.2"));
    await until(() => document.getElementById("add") !== null);

    document.getElementById("add")?.click();
    document.getElementById("send")?.click();
    await until(() => received.some((message) => message.type === "submit"));

    expect(received).toContainEqual({ type: "count", count: 1 });
    expect(received).toContainEqual(
      expect.objectContaining({
        type: "submit",
        output: "## Feedback",
        count: 2,
        url: window.location.href,
      }),
    );
    expect(received.at(-1)).toEqual({ type: "count", count: 0 });
  });

  it("rejects a bundle that needs a module the page runtime lacks", async () => {
    await expect(
      run(buildMountExpression(`require("lodash");`, "9.9.9")),
    ).rejects.toThrow("unsupported module lodash");
    expect(
      (window as unknown as Record<string, unknown>)[PAGE_GLOBAL_KEY],
    ).toBeUndefined();
  });

  it("removes the toolbar and its global on unmount", async () => {
    await run(buildMountExpression(FAKE_AGENTATION, "3.1.2"));
    await until(() => document.getElementById("fake-agentation") !== null);
    await run(UNMOUNT_EXPRESSION);
    await until(() => document.getElementById("fake-agentation") === null);
    expect(document.querySelector("[data-bb-agentation-root]")).toBeNull();
    expect(await run(STATE_EXPRESSION)).toBeNull();
  });

  it("forwards page events to the bb bridge once", async () => {
    const posted: unknown[] = [];
    (globalThis as Record<string, unknown>).bb = {
      postMessage: (data: unknown) => posted.push(data),
    };
    await run(BRIDGE_EXPRESSION);
    await run(BRIDGE_EXPRESSION);
    window.dispatchEvent(
      new CustomEvent(PAGE_EVENT_NAME, {
        detail: JSON.stringify({ type: "count", count: 3 }),
      }),
    );
    window.dispatchEvent(
      new CustomEvent(PAGE_EVENT_NAME, { detail: "not json" }),
    );
    expect(posted).toEqual([{ type: "count", count: 3 }]);
    delete (globalThis as Record<string, unknown>).bb;
    delete (globalThis as Record<string, unknown>).__bbAgentationBridge;
  });
});

describe("agentation module scope", () => {
  it("gives the bundle a scoped process.env without defining a page global", async () => {
    const reader = `"use strict";
const { jsx } = require("react/jsx-runtime");
exports.loadAnnotations = () => [];
exports.Agentation = () =>
  jsx("div", { id: "mode", "data-mode": process.env.NODE_ENV });
`;
    const saved = (globalThis as Record<string, unknown>).process;
    Object.defineProperty(globalThis, "process", {
      value: undefined,
      configurable: true,
    });
    try {
      await run(buildMountExpression(reader, "3.1.2"));
      await until(() => document.getElementById("mode") !== null);
      expect(document.getElementById("mode")?.getAttribute("data-mode")).toBe(
        "development",
      );
    } finally {
      Object.defineProperty(globalThis, "process", {
        value: saved,
        configurable: true,
      });
    }
  });
});

describe("agentation under a strict style CSP", () => {
  it("adopts blocked Agentation styles as constructable stylesheets and cleans up", async () => {
    const styled = `"use strict";
const { jsx } = require("react/jsx-runtime");
exports.loadAnnotations = () => [];
exports.Agentation = () => {
  const style = document.createElement("style");
  style.setAttribute("data-agentation-styles", "toolbar");
  style.textContent = ".x { color: red }";
  Object.defineProperty(style, "sheet", { value: null });
  document.head.appendChild(style);
  return jsx("div", { id: "styled" });
};
`;
    const replaced: string[] = [];
    class FakeSheet {
      replaceSync(css: string) {
        replaced.push(css);
      }
    }
    const documentWithSheets = document as Document & {
      adoptedStyleSheets: unknown[];
    };
    vi.stubGlobal("CSSStyleSheet", FakeSheet);
    documentWithSheets.adoptedStyleSheets = [];
    try {
      await run(buildMountExpression(styled, "3.1.2"));
      await until(() => document.getElementById("styled") !== null);
      document.dispatchEvent(
        Object.assign(new Event("securitypolicyviolation"), {
          violatedDirective: "style-src-elem",
        }),
      );
      await until(() => documentWithSheets.adoptedStyleSheets.length === 1);
      expect(replaced).toEqual([".x { color: red }"]);

      document.dispatchEvent(
        Object.assign(new Event("securitypolicyviolation"), {
          violatedDirective: "style-src-elem",
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(documentWithSheets.adoptedStyleSheets).toHaveLength(1);

      await run(UNMOUNT_EXPRESSION);
      expect(documentWithSheets.adoptedStyleSheets).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      document.head.innerHTML = "";
    }
  });
});
