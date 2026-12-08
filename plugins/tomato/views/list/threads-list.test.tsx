// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Project, ProjectThread } from "../../shared/contract.js";

const sidebarThreads = [
  { id: "thr_old", displayTitle: "Old", updatedAt: 100 },
  { id: "thr_loose", displayTitle: "Loose", updatedAt: 500 },
  { id: "thr_new", displayTitle: "New", updatedAt: 900 },
  { id: "thr_hidden", displayTitle: "Hidden", updatedAt: 950, isHidden: true },
  {
    id: "thr_archived",
    displayTitle: "Archived",
    updatedAt: 990,
    isArchived: true,
  },
].map((thread) => ({ isHidden: false, isArchived: false, ...thread }));

vi.mock("@get-bb/plugin-sdk/app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@get-bb/plugin-sdk/app")>()),
  experimental_useSidebarThreads: () => ({
    status: "ready",
    threads: sidebarThreads,
  }),
}));
vi.mock("../tasks/thread-link.js", () => ({
  ThreadLink: ({ title }: { title: string }) => <button>{title}</button>,
}));

import { ThreadsList } from "./threads-list.js";

function attached(id: string, projectId: string): ProjectThread {
  return {
    id: `pt_${id}`,
    threadId: id,
    projectId,
    title: id,
    attachedAt: "2020-01-01T00:00:00.000Z",
  } as ProjectThread;
}

describe("ThreadsList", () => {
  it("lists every visible thread, attached or not, most recent first", () => {
    const projects = [
      { id: "a", name: "Alpha" },
      { id: "b", name: "Beta" },
    ] as Project[];
    const { container } = render(
      <ThreadsList
        projects={projects}
        threadsByProject={
          new Map([
            ["a", [attached("thr_old", "a")]],
            ["b", [attached("thr_new", "b")]],
          ])
        }
        busyThreadIds={new Set()}
      />,
    );
    const order = [
      ...container.querySelectorAll("[data-project-thread-id]"),
    ].map((node) => node.getAttribute("data-project-thread-id"));
    expect(order).toEqual(["thr_new", "thr_loose", "thr_old"]);
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Loose")).toBeTruthy();
  });
});
