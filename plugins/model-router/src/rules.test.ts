import { describe, expect, it } from "vitest";
import { classify, countPaths, countTaskLines } from "./rules.js";

function tierOf(
  text: string,
  options: { planMode?: boolean; projectMention?: boolean } = {},
) {
  return classify({
    text,
    planMode: options.planMode ?? false,
    projectMention: options.projectMention ?? false,
  }).tier;
}

describe("classify", () => {
  it.each([
    "change heading text style to body.xs in apps/app/src/Foo.tsx",
    "rename `fooBar` to `bazQux` in utils.ts",
    "fix typo in the onboarding label",
    "use the spacing-2 design token for the card gap",
  ])("routes mechanical edits to quick: %s", (text) => {
    expect(tierOf(text)).toBe("quick");
  });

  it.each([
    "why does the composer lose focus after sending?",
    "debug the flaky pane split test",
    "investigate the memory leak in the daemon session manager",
    "redesign the thread list architecture",
  ])("routes debugging and design to deep: %s", (text) => {
    expect(tierOf(text)).toBe("deep");
  });

  it("routes stack traces to deep", () => {
    expect(
      tierOf(
        "TypeError: x is undefined\n    at render (apps/app/src/Foo.tsx:12:3)\n    at main (index.ts:4:1)",
      ),
    ).toBe("deep");
  });

  it("routes plan mode and many files to deep", () => {
    expect(tierOf("add a settings toggle", { planMode: true })).toBe("deep");
    expect(tierOf("update a.ts, b.ts, c.ts and d.ts to use the new helper")).toBe(
      "deep",
    );
  });

  it("routes project mentions, epics and task lists to orchestrator", () => {
    expect(tierOf("start this", { projectMention: true })).toBe("orchestrator");
    expect(tierOf("build the whole new app for invoices")).toBe("orchestrator");
    expect(tierOf("- one\n- two\n- three\n- four")).toBe("orchestrator");
  });

  it("routes questions and unclear scope to standard", () => {
    expect(tierOf("what should the default font size be?")).toBe("standard");
    expect(tierOf("add an export button to the report page")).toBe("standard");
  });

  it("lets a prefix override the rules and strips it", () => {
    const result = classify({
      text: "#deep change text color in Foo.tsx",
      planMode: false,
      projectMention: false,
    });
    expect(result).toMatchObject({
      tier: "deep",
      overridden: true,
      text: "change text color in Foo.tsx",
    });
    expect(tierOf("#orch fix typo", { projectMention: false })).toBe(
      "orchestrator",
    );
    expect(tierOf("#quick debug this", {})).toBe("quick");
  });
});

describe("counters", () => {
  it("counts distinct paths and task lines", () => {
    expect(countPaths("edit src/a.ts and src/a.ts then b.tsx")).toBe(2);
    expect(countTaskLines("1. a\n2) b\n- [ ] c\nplain")).toBe(3);
  });
});
