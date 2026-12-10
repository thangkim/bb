import { describe, expect, it } from "vitest";
import {
  formatDueDateChip,
  parseQuickTask,
  type QuickParseContext,
} from "./parse.js";

const WED = new Date(2026, 11, 9);
const FRI = new Date(2026, 11, 11);
const NEW_YEARS_EVE = new Date(2026, 11, 31);

const projects = [
  { id: "p-bb", name: "Build BB", prefix: "BB" },
  { id: "p-web", name: "Website", prefix: "WEB" },
  { id: "p-prog", name: "Progress", prefix: "PRG" },
];
const labels = [
  { id: "l-fe", name: "frontend" },
  { id: "l-bug", name: "bug" },
  { id: "l-bugfix", name: "bug fix" },
];

function ctx(today: Date, overrides: Partial<QuickParseContext> = {}) {
  return { projects, labels, today, ...overrides };
}
const parse = (input: string, today: Date = WED) =>
  parseQuickTask(input, ctx(today));
const due = (input: string, today: Date = WED) => parse(input, today).dueDate;

describe("priority", () => {
  it.each([
    ["Task p1", "urgent"],
    ["Task P2", "high"],
    ["Task p3", "medium"],
    ["Task p4", "low"],
    ["Task priority 1", "urgent"],
    ["Task priority three", "medium"],
    ["Task prio 2", "high"],
    ["Task urgent priority", "urgent"],
    ["Task high priority", "high"],
    ["Task medium priority", "medium"],
    ["Task low priority", "low"],
    ["Task priority low", "low"],
  ])("%s -> %s", (input, expected) => {
    const result = parse(input);
    expect(result.priority).toBe(expected);
    expect(result.title).toBe("Task");
  });

  it("ignores bare words and in-word matches", () => {
    for (const input of [
      "Make it urgent",
      "A high bar",
      "ap1 launch",
      "p5 plan",
      "p10",
    ]) {
      const result = parse(input);
      expect(result.priority).toBeNull();
      expect(result.title).toBe(input);
    }
  });
});

describe("due dates", () => {
  it("resolves relative keywords", () => {
    expect(due("a today")).toBe("2026-12-09");
    expect(due("a tod")).toBe("2026-12-09");
    expect(due("a tomorrow")).toBe("2026-12-10");
    expect(due("a tmr")).toBe("2026-12-10");
    expect(due("a tmrw")).toBe("2026-12-10");
  });

  it("resolves weekdays to the next occurrence, never today", () => {
    expect(due("a friday")).toBe("2026-12-11");
    expect(due("a fri")).toBe("2026-12-11");
    expect(due("a wednesday")).toBe("2026-12-16");
    expect(due("a friday", FRI)).toBe("2026-12-18");
  });

  it("next <weekday> is the coming weekday plus seven days", () => {
    expect(due("a next friday")).toBe("2026-12-18");
    expect(due("a next friday", FRI)).toBe("2026-12-25");
    expect(due("a next mon")).toBe("2026-12-21");
  });

  it("resolves week and month shortcuts", () => {
    expect(due("a next week")).toBe("2026-12-14");
    expect(due("a end of week")).toBe("2026-12-11");
    expect(due("a eow")).toBe("2026-12-11");
    expect(due("a eow", FRI)).toBe("2026-12-11");
    expect(due("a next month")).toBe("2027-01-01");
    expect(due("a end of month")).toBe("2026-12-31");
    expect(due("a eom", new Date(2028, 1, 10))).toBe("2028-02-29");
  });

  it("resolves in N units", () => {
    expect(due("a in 3 days")).toBe("2026-12-12");
    expect(due("a in 2 weeks")).toBe("2026-12-23");
    expect(due("a in a week")).toBe("2026-12-16");
    expect(due("a in 2d")).toBe("2026-12-11");
    expect(due("a in 3w")).toBe("2026-12-30");
    expect(due("a in 30 days")).toBe("2027-01-08");
  });

  it("resolves month-day forms", () => {
    for (const text of [
      "dec 20",
      "december 20",
      "20 dec",
      "dec 20th",
      "12/20",
    ]) {
      expect(due(`a ${text}`)).toBe("2026-12-20");
    }
  });

  it("keeps today's date but rolls past dates to next year", () => {
    expect(due("a dec 9")).toBe("2026-12-09");
    expect(due("a dec 8")).toBe("2027-12-08");
    expect(due("a jan 5", NEW_YEARS_EVE)).toBe("2027-01-05");
    expect(due("a dec 30", NEW_YEARS_EVE)).toBe("2027-12-30");
    expect(due("a 12/05")).toBe("2027-12-05");
  });

  it("respects explicit years", () => {
    expect(due("a dec 20 2027")).toBe("2027-12-20");
    expect(due("a dec 1 2020")).toBe("2020-12-01");
    expect(due("a 2027-12-20")).toBe("2027-12-20");
    expect(due("a 12/20/2028")).toBe("2028-12-20");
  });

  it("rejects invalid dates and leaves them in the title", () => {
    for (const input of ["a feb 30", "a 2026-02-30", "a 13/40", "a 31 apr"]) {
      const result = parse(input);
      expect(result.dueDate).toBeNull();
      expect(result.title).toBe(input);
    }
  });

  it("finds feb 29 in the next leap year", () => {
    expect(due("a feb 29")).toBe("2028-02-29");
  });

  it("consumes leading due/by/on/deadline words", () => {
    for (const prefix of ["due", "by", "on", "due on", "deadline"]) {
      const result = parse(`Pay rent ${prefix} friday`);
      expect(result.dueDate).toBe("2026-12-11");
      expect(result.title).toBe("Pay rent");
    }
  });

  it("does not match inside words or possessives", () => {
    for (const input of [
      "today's notes",
      "Saturday-ish plan",
      "stodgy",
      "mayday 5",
    ]) {
      expect(parse(input).dueDate).toBeNull();
    }
  });

  it("is not shifted by timezone or time of day", () => {
    expect(due("a today", new Date(2026, 11, 9, 23, 59, 59))).toBe(
      "2026-12-09",
    );
    expect(due("a tomorrow", new Date(2026, 11, 9, 0, 0, 1))).toBe(
      "2026-12-10",
    );
  });
});

describe("projects", () => {
  it("matches #prefix and #name case-insensitively", () => {
    expect(parse("Task #bb").projectId).toBe("p-bb");
    expect(parse("Task #BB").projectId).toBe("p-bb");
    expect(parse("Task #website").projectId).toBe("p-web");
  });

  it("matches multi-word names and the hyphen form, longest first", () => {
    const spaced = parse("Task #build bb now");
    expect(spaced.projectId).toBe("p-bb");
    expect(spaced.title).toBe("Task now");
    expect(parse("Task #build-bb").projectId).toBe("p-bb");
    expect(parse("Task #build-bb").title).toBe("Task");
  });

  it("does not match a longer word", () => {
    const result = parse("Task #bbx");
    expect(result.projectId).toBeNull();
    expect(result.title).toBe("Task #bbx");
    expect(
      parseQuickTask("Task #bbx", {
        ...ctx(WED),
        projects: [...projects, { id: "p-bbx", name: "BBX", prefix: "BBX" }],
      }).projectId,
    ).toBe("p-bbx");
  });

  it("matches in/for only with known project names", () => {
    expect(parse("Fix it in BB").projectId).toBe("p-bb");
    expect(parse("Fix it in Build BB").projectId).toBe("p-bb");
    expect(parse("Fix it for website").projectId).toBe("p-web");
    const unknown = parse("Fix it in xyz");
    expect(unknown.projectId).toBeNull();
    expect(unknown.title).toBe("Fix it in xyz");
  });

  it("does not treat 'in progress' as a project unless one is named that", () => {
    const none = parseQuickTask("Ticket in progress review", {
      ...ctx(WED),
      projects: [projects[0]!],
    });
    expect(none.projectId).toBeNull();
    expect(none.title).toBe("Ticket in progress review");
    expect(parse("Ticket in progress").projectId).toBe("p-prog");
  });

  it("uses the first project by position when several match", () => {
    const result = parse("Task #web #bb");
    expect(result.projectId).toBe("p-web");
    expect(result.title).toBe("Task");
    expect(result.tokens.map((t) => t.text)).toEqual(["#web", "#bb"]);
  });
});

describe("status and labels", () => {
  it("matches explicit status tokens only", () => {
    expect(parse("Task status:done").status).toBe("done");
    expect(parse("Task STATUS:todo").status).toBe("todo");
    expect(parse("Task status:done").title).toBe("Task");
    expect(parse("Task is done").status).toBeNull();
    expect(parse("Task status:unknown").status).toBeNull();
  });

  it("matches known labels, longest first, and keeps unknown ones", () => {
    expect(parse("Task @frontend @bug").labelIds).toEqual(["l-fe", "l-bug"]);
    expect(parse("Task @bug fix").labelIds).toEqual(["l-bugfix"]);
    const unknown = parse("Task @foo @FRONTEND");
    expect(unknown.labelIds).toEqual(["l-fe"]);
    expect(unknown.title).toBe("Task @foo");
  });

  it("does not match labels inside email addresses", () => {
    const result = parse("Mail me@frontend.com");
    expect(result.labelIds).toEqual([]);
  });

  it("works with no labels or projects", () => {
    const result = parseQuickTask("Task @bug #bb p2", {
      projects: [],
      labels: [],
      today: WED,
    });
    expect(result.labelIds).toEqual([]);
    expect(result.projectId).toBeNull();
    expect(result.priority).toBe("high");
    expect(result.title).toBe("Task @bug #bb");
  });
});

describe("combined input", () => {
  it("extracts every field from a sentence", () => {
    const result = parse("Fix login bug in BB p1 due friday @frontend");
    expect(result).toMatchObject({
      title: "Fix login bug",
      projectId: "p-bb",
      priority: "urgent",
      dueDate: "2026-12-11",
      status: null,
      labelIds: ["l-fe"],
    });
    expect(result.tokens.map((t) => [t.kind, t.text])).toEqual([
      ["project", "in BB"],
      ["priority", "p1"],
      ["dueDate", "due friday"],
      ["label", "@frontend"],
    ]);
  });

  it("lets the last occurrence win but removes all spans", () => {
    const result = parse("Ship p1 and p3 tomorrow then friday");
    expect(result.priority).toBe("medium");
    expect(result.dueDate).toBe("2026-12-11");
    expect(result.tokens).toHaveLength(4);
    expect(result.title).toBe("Ship and then");
  });

  it("token spans equal the original substrings and are sorted", () => {
    const input = "  Plan   #bb   p2 by dec 20th, @bug  status:done ";
    const result = parse(input);
    for (const token of result.tokens) {
      expect(input.slice(token.start, token.end)).toBe(token.text);
    }
    const starts = result.tokens.map((t) => t.start);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    expect(result.title).toBe("Plan");
  });

  it("strips dangling connectors only around removed tokens", () => {
    expect(parse("Call mom, tomorrow").title).toBe("Call mom");
    expect(parse("Write report by tomorrow").title).toBe("Write report");
    expect(parse("Check in").title).toBe("Check in");
    expect(parse("Review PR p2 in").title).toBe("Review PR");
  });

  it("returns an empty title when only tokens remain", () => {
    expect(parse("p1 tomorrow #bb").title).toBe("");
    expect(parse("due friday").title).toBe("");
    expect(parse("").title).toBe("");
    expect(parse("   ").tokens).toEqual([]);
  });

  it("does not produce false positives on plain sentences", () => {
    for (const input of [
      "Plan high level design for today's standup notes",
      "Update the sunny day mode in settings",
      "Read about low latency and high availability",
    ]) {
      const result = parse(input);
      expect(result.tokens).toEqual([]);
      expect(result.title).toBe(input);
    }
  });
});

describe("formatDueDateChip", () => {
  it("formats relative and absolute dates", () => {
    expect(formatDueDateChip("2026-12-09", WED)).toBe("Today");
    expect(formatDueDateChip("2026-12-10", WED)).toBe("Tomorrow");
    expect(formatDueDateChip("2026-12-11", WED)).toBe("Fri");
    expect(formatDueDateChip("2026-12-15", WED)).toBe("Tue");
    expect(formatDueDateChip("2026-12-16", WED)).toBe("Dec 16");
    expect(formatDueDateChip("2026-12-20", WED)).toBe("Dec 20");
    expect(formatDueDateChip("2027-12-20", WED)).toBe("Dec 20, 2027");
    expect(formatDueDateChip("2026-12-01", WED)).toBe("Dec 1");
  });

  it("handles year boundaries", () => {
    expect(formatDueDateChip("2027-01-01", NEW_YEARS_EVE)).toBe("Tomorrow");
    expect(formatDueDateChip("2027-01-03", NEW_YEARS_EVE)).toBe("Sun");
  });
});
