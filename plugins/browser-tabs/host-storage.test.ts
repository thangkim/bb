// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  parseBrowserHistory,
  readBrowserHistories,
} from "./host-storage.js";

afterEach(() => {
  window.localStorage.clear();
});

describe("host browser history shape", () => {
  it("reads a JSON array of { url, title, visitedAt } from bb.thread.browserHistory-<thread>-1", () => {
    window.localStorage.setItem(
      "bb.thread.browserHistory-thr_a-1",
      JSON.stringify([
        { url: "https://a.dev/", title: " A ", visitedAt: 10 },
        { url: "https://b.dev/", visitedAt: 5 },
      ]),
    );
    expect(readBrowserHistories(window.localStorage)).toEqual([
      [
        { url: "https://a.dev/", title: "A", visitedAt: 10 },
        { url: "https://b.dev/", title: null, visitedAt: 5 },
      ],
    ]);
  });

  it("ignores other keys and other key versions", () => {
    const entries = JSON.stringify([
      { url: "https://a.dev/", title: "A", visitedAt: 1 },
    ]);
    window.localStorage.setItem("bb.thread.browserHistory-thr_a-2", entries);
    window.localStorage.setItem("bb.thread.browserHistory--1x", entries);
    window.localStorage.setItem("other", entries);
    expect(readBrowserHistories(window.localStorage)).toEqual([]);
  });

  it("drops malformed entries and unparseable values", () => {
    expect(parseBrowserHistory(null)).toEqual([]);
    expect(parseBrowserHistory("not json")).toEqual([]);
    expect(parseBrowserHistory('{"url":"https://a.dev/"}')).toEqual([]);
    expect(
      parseBrowserHistory(
        JSON.stringify([
          null,
          { url: "", visitedAt: 1 },
          { url: "https://a.dev/", visitedAt: "1" },
          { url: "https://a.dev/", visitedAt: 1 },
        ]),
      ),
    ).toEqual([{ url: "https://a.dev/", title: null, visitedAt: 1 }]);
  });
});
