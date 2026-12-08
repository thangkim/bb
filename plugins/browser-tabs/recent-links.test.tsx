// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, screen } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app.js"));
const registration = app.browserToolbarActions.find(
  (action) => action.id === "recent-links",
);

const slotProps = {
  threadId: "thr_a",
  tabId: "tab_a",
  url: "",
  isCompactViewport: false,
  experimental_page: null,
};

afterEach(() => {
  document.body.replaceChildren();
  window.localStorage.clear();
});

function renderTab(openUrl: (url: string) => boolean) {
  if (registration === undefined) throw new Error("action not registered");
  const Action = registration.component;
  const slot = renderSlot(
    {
      component: () => (
        <div data-app-browser="">
          <div>
            <Action {...slotProps} />
          </div>
          <div data-testid="content" />
        </div>
      ),
    },
    {},
    { openUrl },
  );
  return { content: screen.getByTestId("content"), slot };
}

describe("recent links", () => {
  it("lists recent links in an empty tab and opens one through openUrl", async () => {
    window.localStorage.setItem(
      "bb.thread.browserHistory-thr_other-1",
      JSON.stringify([
        { url: "https://docs.dev/guide", title: "Guide", visitedAt: 2 },
        { url: "https://news.dev/", title: null, visitedAt: 1 },
      ]),
    );
    const opened: string[] = [];
    const { content, slot } = renderTab((url) => (opened.push(url), true));

    const guide = await screen.findByRole("button", { name: /Guide/ });
    expect(content.contains(guide)).toBe(true);
    expect(screen.getByRole("button", { name: /news\.dev/ })).toBeTruthy();

    await act(async () => guide.click());

    expect(opened).toEqual(["https://docs.dev/guide"]);
    slot.unmount();
  });

  it("renders nothing when no thread has browsing history", async () => {
    const { content, slot } = renderTab(() => true);
    await act(async () => undefined);
    expect(content.childElementCount).toBe(0);
    slot.unmount();
  });
});
