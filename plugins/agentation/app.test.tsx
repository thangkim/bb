// @vitest-environment jsdom
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ExperimentalPluginBrowserPage,
  ExperimentalPluginBrowserPageEvaluateOptions,
  ExperimentalPluginBrowserToolbarActionProps,
  JsonValue,
} from "@get-bb/plugin-sdk/app";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));

afterEach(cleanup);

const BUNDLE = {
  version: "3.1.2",
  source: "exports.Agentation = () => null;",
  checkedAt: 1,
  updateError: null,
};

function createFakePage() {
  const listeners = new Set<(data: JsonValue) => void>();
  let mounted = false;
  const evaluate = vi.fn(
    async (
      expression: string,
      options?: ExperimentalPluginBrowserPageEvaluateOptions,
    ): Promise<JsonValue> => {
      if (options?.world !== "main") {
        return true;
      }
      if (expression.includes("instance.unmount()")) {
        mounted = false;
        return null;
      }
      if (expression.includes("exports.Agentation")) {
        mounted = true;
        return { version: BUNDLE.version, count: 0 };
      }
      return mounted ? { version: BUNDLE.version, count: 0 } : null;
    },
  );
  const page: ExperimentalPluginBrowserPage = {
    evaluate,
    onMessage(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    page,
    evaluate,
    emit(data: JsonValue) {
      for (const listener of listeners) {
        listener(data);
      }
    },
  };
}

function props(
  page: ExperimentalPluginBrowserPage | null,
  overrides: Partial<ExperimentalPluginBrowserToolbarActionProps> = {},
): ExperimentalPluginBrowserToolbarActionProps {
  return {
    threadId: "thr_1",
    tabId: "browser:1",
    url: "http://localhost:5173/",
    isCompactViewport: false,
    experimental_page: page,
    ...overrides,
  };
}

function registration() {
  const action = app.browserToolbarActions[0];
  if (action === undefined) {
    throw new Error("Expected the browser toolbar action.");
  }
  return action;
}

const rpc = {
  bundle: () => BUNDLE,
  save: () => ({ id: "fb_saved" }),
};

describe("AgentationAction", () => {
  it("injects the cached bundle into the page and adds submitted feedback to the prompt", async () => {
    const fake = createFakePage();
    const slot = renderSlot(
      registration(),
      props(fake.page, { tabId: "tab-a" }),
      {
        rpc,
      },
    );

    fireEvent.click(slot.getByRole("button", { name: "Show Agentation" }));
    await waitFor(() => {
      expect(
        slot
          .getByRole("button", { name: /Hide Agentation/ })
          .getAttribute("aria-pressed"),
      ).toBe("true");
    });
    expect(slot.inspection.rpcCalls[0]).toEqual({
      method: "bundle",
      input: { force: false },
    });
    expect(fake.evaluate).toHaveBeenCalledWith(
      expect.stringContaining("exports.Agentation"),
      { world: "main" },
    );

    act(() => {
      fake.emit({ type: "count", count: 2 });
    });
    expect((await slot.findByTestId("agentation-count")).textContent).toBe("2");

    act(() => {
      fake.emit({
        type: "submit",
        url: "http://localhost:5173/checkout",
        title: "Checkout",
        output: "## Page Feedback",
        count: 2,
      });
    });
    await waitFor(() => {
      expect(slot.inspection.composer.draft.mentions).toMatchObject([
        {
          provider: "agentation",
          id: "fb_saved",
          label: "Agentation: 2 notes on localhost:5173",
        },
      ]);
    });
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "save",
      input: {
        url: "http://localhost:5173/checkout",
        title: "Checkout",
        output: "## Page Feedback",
        count: 2,
      },
    });
  });

  it("removes Agentation from the page when toggled off", async () => {
    const fake = createFakePage();
    const slot = renderSlot(
      registration(),
      props(fake.page, { tabId: "tab-b" }),
      {
        rpc,
      },
    );

    fireEvent.click(slot.getByRole("button", { name: "Show Agentation" }));
    await waitFor(() => slot.getByRole("button", { name: /Hide Agentation/ }));
    fireEvent.click(slot.getByRole("button", { name: /Hide Agentation/ }));

    await waitFor(() => slot.getByRole("button", { name: "Show Agentation" }));
    expect(fake.evaluate).toHaveBeenCalledWith(
      expect.stringContaining("instance.unmount()"),
      { world: "main" },
    );
  });

  it("re-injects Agentation after the tab navigates to a new document", async () => {
    const fake = createFakePage();
    const first = renderSlot(
      registration(),
      props(fake.page, { tabId: "tab-c" }),
      {
        rpc,
      },
    );
    fireEvent.click(first.getByRole("button", { name: "Show Agentation" }));
    await waitFor(() => first.getByRole("button", { name: /Hide Agentation/ }));
    first.unmount();

    await fake.page.evaluate("(() => null)()", { world: "main" });
    fake.evaluate.mockClear();
    const navigated = renderSlot(
      registration(),
      props(
        {
          ...fake.page,
          evaluate: async (expression, options) => {
            const result = await fake.evaluate(expression, options);
            return expression.includes("instance ? instance.state()")
              ? null
              : result;
          },
        },
        { tabId: "tab-c", url: "http://localhost:5173/next" },
      ),
      { rpc },
    );

    await waitFor(() => {
      expect(fake.evaluate).toHaveBeenCalledWith(
        expect.stringContaining("exports.Agentation"),
        { world: "main" },
      );
    });
    await navigated.findByRole("button", { name: /Hide Agentation/ });
  });

  it("shows the failure and stays off when the bundle cannot be loaded", async () => {
    const fake = createFakePage();
    const slot = renderSlot(
      registration(),
      props(fake.page, { tabId: "tab-d" }),
      {
        rpc: {
          ...rpc,
          bundle: () => {
            throw new Error("npm is unreachable");
          },
        },
      },
    );

    fireEvent.click(slot.getByRole("button", { name: "Show Agentation" }));
    await waitFor(() => {
      expect(
        slot
          .getByRole("button", { name: "Show Agentation" })
          .getAttribute("title"),
      ).toContain("npm is unreachable");
    });
    expect(
      slot
        .getByRole("button", { name: "Show Agentation" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("is disabled outside the desktop app", () => {
    const slot = renderSlot(registration(), props(null), { rpc });
    expect(
      (
        slot.getByRole("button", {
          name: "Agentation is available in the desktop app",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});
