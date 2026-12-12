import { describe, expect, it, vi } from "vitest";
import {
  cleanTopics,
  fallbackTitle,
  parseModelTitle,
  titleForBlock,
  tomatoTitle,
  type TitleCache,
} from "./titles.js";

function memoryCache(): TitleCache & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (key) => map.get(key) ?? null,
    set: async (key, title) => {
      map.set(key, title);
    },
  };
}

describe("cleanTopics", () => {
  it("drops noisy raw-message titles", () => {
    expect(
      cleanTopics([
        "Fix tooltip layering",
        "Replying to this earlier message in the conversation: x",
        "## Page Feedback: /#status=fail",
      ]),
    ).toEqual(["Fix tooltip layering"]);
  });
});

describe("fallbackTitle", () => {
  it("keeps 3 clean topics and cuts long ones to 40 characters", () => {
    const title = fallbackTitle(["a", "b", "c", "d", "x".repeat(60)]);
    expect(title).toBe("a, b, c");
    expect(fallbackTitle(["x".repeat(60)]).length).toBe(40);
  });
});

describe("parseModelTitle", () => {
  it("takes the first line and strips quotes", () => {
    expect(parseModelTitle('\n"Slack, QA skill"\nextra')).toBe("Slack, QA skill");
    expect(parseModelTitle("   ")).toBeNull();
  });
});

describe("titleForBlock", () => {
  it("calls the model once and reuses the cached title", async () => {
    const model = vi.fn(async () => "QA skill, Tooltips");
    const cache = memoryCache();
    const block = { topics: ["Fix tooltip", "QA skill run"], labels: ["Slack"] };
    expect(await titleForBlock(block, model, cache)).toBe("QA skill, Tooltips, Slack");
    expect(await titleForBlock(block, model, cache)).toBe("QA skill, Tooltips, Slack");
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("falls back to a script title when the model fails", async () => {
    const model = vi.fn(async () => {
      throw new Error("offline");
    });
    const cache = memoryCache();
    const title = await titleForBlock({ topics: ["Fix tooltip"], labels: [] }, model, cache);
    expect(title).toBe("Fix tooltip");
    expect(cache.map.size).toBe(0);
  });

  it("names a block whose thread titles are all noise", async () => {
    const model = vi.fn(async () => "never");
    const title = await titleForBlock(
      { topics: ["## Page Feedback: x"], labels: [] },
      model,
      memoryCache(),
    );
    expect(title).toBe("Agent work");
    expect(model).not.toHaveBeenCalled();
  });

  it("does not call the model for fixed-label blocks", async () => {
    const model = vi.fn(async () => "never");
    expect(
      await titleForBlock({ topics: [], labels: ["Scrolling"] }, model, memoryCache()),
    ).toBe("Scrolling");
    expect(model).not.toHaveBeenCalled();
  });
});

describe("tomatoTitle and project-first titles", () => {
  it("groups tasks under their project name", () => {
    expect(
      tomatoTitle([
        { project: "Agentation", topic: "Copy/send on" },
        { project: "Agentation", topic: "Fix tooltip" },
        { project: "Bots", topic: "Reply bot" },
      ]),
    ).toEqual(["Agentation: Copy/send on, Fix tooltip", "Bots: Reply bot"]);
  });

  it("puts the project first, then plain topics", async () => {
    const model = async () => "Plain work";
    const cache = memoryCache();
    const title = await titleForBlock(
      {
        topics: ["x"],
        labels: ["Slack"],
        tomatoTopics: [{ project: "Agentation", topic: "Copy/send on" }],
      },
      model,
      cache,
    );
    expect(title).toBe("Agentation: Copy/send on; Plain work, Slack");
  });

  it("limits tasks per project and the number of projects", () => {
    const topics = [
      ...["a", "b", "c"].map((topic) => ({ project: "P1", topic })),
      ...["P2", "P3", "P4", "P5"].map((project) => ({ project, topic: "t" })),
    ];
    expect(tomatoTitle(topics)).toEqual([
      "P1: a, b +1",
      "P2: t",
      "P3: t",
      "+2 more projects",
    ]);
  });
});
