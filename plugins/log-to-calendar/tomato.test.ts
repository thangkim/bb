import { describe, expect, it } from "vitest";
import {
  loadProjectIndex,
  resolveThreadLink,
  tomatoPriority,
  type TomatoProject,
} from "./tomato.js";

describe("tomatoPriority", () => {
  it("maps urgent to P1, high to P2, the rest to other", () => {
    expect(tomatoPriority("urgent")).toBe("P1");
    expect(tomatoPriority("high")).toBe("P2");
    expect(tomatoPriority("medium")).toBe("other");
    expect(tomatoPriority("none")).toBe("other");
  });
});

const projects = new Map<string, TomatoProject>([
  ["p1", { name: "Agentation", priority: "P2" }],
  ["p2", { name: "Bots", priority: "P1" }],
  ["p3", { name: "Tools", priority: "other" }],
]);

describe("loadProjectIndex", () => {
  it("indexes projects by id with a mapped priority", async () => {
    const index = await loadProjectIndex(async () =>
      JSON.stringify({
        projects: [
          { id: "p1", name: "Agentation", priority: "high" },
          { id: "p2", name: "Bots", priority: "none" },
        ],
      }),
    );
    expect(index.get("p1")).toEqual({ name: "Agentation", priority: "P2" });
    expect(index.get("p2")).toEqual({ name: "Bots", priority: "other" });
  });

  it("fails on output of the wrong shape", async () => {
    await expect(
      loadProjectIndex(async () => JSON.stringify({ nope: 1 })),
    ).rejects.toThrow();
  });
});

describe("resolveThreadLink", () => {
  const reply = (value: unknown) => async () => JSON.stringify(value);

  it("returns project name, task title and project priority", async () => {
    const link = await resolveThreadLink(
      "thr_1",
      projects,
      reply({ tasks: [{ projectId: "p1", title: "Copy/send on" }], projects: [] }),
    );
    expect(link).toEqual({
      project: "Agentation",
      task: "Copy/send on",
      priority: "P2",
    });
  });

  it("picks the highest priority project when a thread has several", async () => {
    const link = await resolveThreadLink(
      "thr_1",
      projects,
      reply({
        tasks: [
          { projectId: "p3", title: "Low task" },
          { projectId: "p2", title: "Urgent task" },
        ],
        projects: [],
      }),
    );
    expect(link).toEqual({ project: "Bots", task: "Urgent task", priority: "P1" });
  });

  it("uses a null task for a thread attached to a project only", async () => {
    const link = await resolveThreadLink(
      "thr_1",
      projects,
      reply({
        tasks: [],
        projects: [{ id: "p1", name: "Agentation", priority: "high" }],
      }),
    );
    expect(link).toEqual({ project: "Agentation", task: null, priority: "P2" });
  });

  it("returns null for a thread with no Tomato link", async () => {
    expect(
      await resolveThreadLink("thr_1", projects, reply({ tasks: [], projects: [] })),
    ).toBeNull();
  });
});
