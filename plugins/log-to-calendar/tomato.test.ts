import { describe, expect, it } from "vitest";
import { loadThreadPriorities, tomatoPriority } from "./tomato.js";

describe("tomatoPriority", () => {
  it("maps urgent to P1, high to P2, the rest to other", () => {
    expect(tomatoPriority("urgent")).toBe("P1");
    expect(tomatoPriority("high")).toBe("P2");
    expect(tomatoPriority("medium")).toBe("other");
    expect(tomatoPriority("none")).toBe("other");
  });
});

describe("loadThreadPriorities", () => {
  it("keeps the highest priority when a thread is in two projects", async () => {
    const run = async (args: string[]): Promise<string> => {
      if (args[2] === "list") {
        return JSON.stringify({
          projects: [
            { prefix: "AAA", priority: "high" },
            { prefix: "BBB", priority: "urgent" },
            { prefix: "CCC", priority: "low" },
          ],
        });
      }
      const threads: Record<string, string[]> = {
        AAA: ["thr_1", "thr_2"],
        BBB: ["thr_2"],
      };
      return JSON.stringify({
        projectThreads: (threads[args[3] ?? ""] ?? []).map((threadId) => ({
          threadId,
        })),
      });
    };
    const map = await loadThreadPriorities(run);
    expect(map.get("thr_1")).toBe("P2");
    expect(map.get("thr_2")).toBe("P1");
    expect(map.has("thr_3")).toBe(false);
  });

  it("fails on output of the wrong shape", async () => {
    await expect(
      loadThreadPriorities(async () => JSON.stringify({ nope: 1 })),
    ).rejects.toThrow();
  });
});
