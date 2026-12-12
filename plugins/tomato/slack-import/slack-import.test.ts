import { describe, expect, it } from "vitest";
import { SLACK_LINK } from "./contract";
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
  it("includes the link twice, for reading and the source line", () => {
    const url = "https://acme.slack.com/archives/C1/p1";
    expect(slackTaskPrompt(url).split(url)).toHaveLength(3);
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
    const prompt = slackTaskPrompt("https://acme.slack.com/archives/C1/p1", ["Fix empty space"]);
    expect(prompt).toContain("in English");
    expect(prompt).toContain('"Fix empty space"');
    expect(prompt).toContain("2-5 words");
  });
});
