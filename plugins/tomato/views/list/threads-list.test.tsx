// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Project, ProjectThread } from "../../shared/contract.js";

vi.mock("../tasks/thread-order.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../tasks/thread-order.js")>()),
  useThreadActivity: () => new Map([["thr_old", 100], ["thr_new", 900]]),
}));
vi.mock("../tasks/thread-link.js", () => ({
  ThreadLink: ({ title }: { title: string }) => <button>{title}</button>,
}));

import { ThreadsList } from "./threads-list.js";

function thread(id: string, projectId: string): ProjectThread {
  return {
    id: `pt_${id}`,
    threadId: id,
    projectId,
    title: id,
    attachedAt: "2020-01-01T00:00:00.000Z",
  } as ProjectThread;
}

describe("ThreadsList", () => {
  it("orders threads across projects with the most recent first", () => {
    const projects = [
      { id: "a", name: "Alpha" },
      { id: "b", name: "Beta" },
    ] as Project[];
    const { container } = render(
      <ThreadsList
        projects={projects}
        threadsByProject={
          new Map([
            ["a", [thread("thr_old", "a")]],
            ["b", [thread("thr_new", "b")]],
          ])
        }
        busyThreadIds={new Set()}
        unarchivedThreadIds={null}
      />,
    );
    const order = [...container.querySelectorAll("[data-project-thread-id]")]
      .map((node) => node.getAttribute("data-project-thread-id"));
    expect(order).toEqual(["thr_new", "thr_old"]);
    expect(screen.getByText("Beta")).toBeTruthy();
  });
});
