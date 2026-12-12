import { describe, expect, it } from "vitest";
import { SLACK_LINK } from "./contract";
import { parseSlackLink, readScript } from "./browseros";
import { parseSlackFailure, parseSlackTask, slackTaskPrompt } from "./index";

describe("SLACK_LINK", () => {
  it("accepts a message link and rejects other text", () => {
    expect(
      SLACK_LINK.test("https://acme.slack.com/archives/C123/p1700000000000100"),
    ).toBe(true);
    expect(SLACK_LINK.test("fix the bug https://acme.slack.com/archives/C1/p1")).toBe(false);
    expect(SLACK_LINK.test("https://example.com/archives/C1/p1")).toBe(false);
  });
});

describe("parseSlackTask", () => {
  it("reads JSON wrapped in prose or a code fence", () => {
    const output = 'Here it is:\n```json\n{"title":"Fix  login","description":"Body"}\n```';
    expect(parseSlackTask(output)).toEqual({ title: "Fix login", description: "Body" });
  });

  it("truncates a long title", () => {
    const task = parseSlackTask(JSON.stringify({ title: "x".repeat(100), description: "" }));
    expect(task?.title).toHaveLength(40);
  });

  it("returns null for bad output", () => {
    expect(parseSlackTask("no json")).toBeNull();
    expect(parseSlackTask('{"title":"","description":"a"}')).toBeNull();
  });
});

describe("slackTaskPrompt", () => {
  it("includes the link in the source line and wraps the thread", () => {
    const url = "https://acme.slack.com/archives/C1/p1";
    expect(slackTaskPrompt(url, "thread").split(url)).toHaveLength(2);
  });
});

describe("parseSlackFailure", () => {
  it("returns the error sentence and ignores a task reply", () => {
    expect(parseSlackFailure('{"error":"Slack is not connected."}')).toBe("Slack is not connected.");
    expect(parseSlackFailure('{"title":"A","description":"B"}')).toBeNull();
  });
});

describe("slackTaskPrompt style", () => {
  it("asks for English and passes title examples", () => {
    const prompt = slackTaskPrompt("https://acme.slack.com/archives/C1/p1", "thread", ["Fix empty space"]);
    expect(prompt).toContain("in English");
    expect(prompt).toContain('"Fix empty space"');
    expect(prompt).toContain("2-5 words");
  });
});

describe("parseSlackLink", () => {
  it("splits the timestamp and keeps the host", () => {
    expect(
      parseSlackLink("https://acme.slack.com/archives/C0C8LR1T24V/p1796198354271339"),
    ).toEqual({
      host: "acme.slack.com",
      channel: "C0C8LR1T24V",
      messageTs: "1796198354.271339",
      threadTs: "1796198354.271339",
    });
  });

  it("uses thread_ts for a reply link", () => {
    const ref = parseSlackLink(
      "https://acme.slack.com/archives/C1/p1796198373180349?thread_ts=1796198354.271339&cid=C1",
    );
    expect(ref?.threadTs).toBe("1796198354.271339");
    expect(ref?.messageTs).toBe("1796198373.180349");
  });

  it("rejects other links", () => {
    expect(parseSlackLink("https://example.com/archives/C1/p1796198373180349")).toBeNull();
  });
});

describe("readScript", () => {
  it("embeds the inputs as JSON and opens the messages entry URL", () => {
    const ref = parseSlackLink("https://acme.slack.com/archives/C1/p1796198354271339")!;
    const script = readScript(ref);
    expect(script).toContain("https://acme.slack.com/messages/C1/p1796198354271339");
    expect(script).toContain('"threadTs":"1796198354.271339"');
  });
});
