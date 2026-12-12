import { describe, expect, it } from "vitest";
import {
  chromiumTimeToUnixMs,
  classifyApp,
  classifyUrl,
  unixMsToChromiumTime,
} from "./sources.js";

describe("classifyUrl", () => {
  it("marks social sites as scrolling, including subdomains", () => {
    expect(classifyUrl("https://www.instagram.com/direct/inbox/")?.lane).toBe("scrolling");
    expect(classifyUrl("https://m.facebook.com/")?.lane).toBe("scrolling");
    expect(classifyUrl("https://www.tiktok.com/foryou")?.lane).toBe("scrolling");
  });

  it("labels Slack as blue work", () => {
    expect(classifyUrl("https://app.slack.com/client/T1/C1")).toEqual({
      lane: "other",
      label: "Slack",
    });
  });

  it("ignores work sites, unknown pages and lookalike hosts", () => {
    expect(classifyUrl("https://github.com/holistics/x")).toBeNull();
    expect(classifyUrl("https://notinstagram.com/")).toBeNull();
    expect(classifyUrl("not a url")).toBeNull();
  });
});

describe("classifyApp", () => {
  it("maps desktop apps to lanes", () => {
    expect(classifyApp("com.vng.zalo")?.lane).toBe("dance");
    expect(classifyApp("notion.id")?.label).toBe("Notion");
    expect(classifyApp("com.apple.finder")).toBeNull();
  });
});

describe("chromium time", () => {
  it("round-trips unix milliseconds", () => {
    const ms = Date.UTC(2026, 11, 11, 10, 30);
    expect(chromiumTimeToUnixMs(unixMsToChromiumTime(ms))).toBe(ms);
  });
});
