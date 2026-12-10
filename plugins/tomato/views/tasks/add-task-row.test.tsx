// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  installTestPluginRuntime,
  renderSlot,
} from "@get-bb/plugin-sdk/testing/app";
import { makeProject, rpcInput } from "../../test-fixtures.js";

window.matchMedia ??= (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
});
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

installTestPluginRuntime();
const { AddTaskRow } = await import("./checklist.js");
const { TasksRefreshProvider } = await import("../../shell/refresh.js");

afterEach(cleanup);

const PROJECT = makeProject({ id: "01HZZZZZZZZZZZZZZZZZZZZZP1" });

function Harness() {
  return (
    <TasksRefreshProvider>
      <AddTaskRow projectId={PROJECT.id} onError={() => {}} />
    </TasksRefreshProvider>
  );
}

function setup() {
  const calls: Array<Record<string, unknown>> = [];
  const slot = renderSlot(
    { component: Harness },
    {},
    {
      rpc: {
        listProjects: () => ({ projects: [PROJECT] }),
        listLabels: () => ({ labels: [] }),
        createTask: (raw: unknown) => {
          calls.push(rpcInput(raw));
          return { ok: true };
        },
      },
    },
  );
  fireEvent.click(slot.getByRole("button", { name: "Add task" }));
  return { slot, calls };
}

describe("add task row quick parse", () => {
  it("creates a task from natural language", async () => {
    const { slot, calls } = setup();
    const input = slot.getByLabelText("New task title");
    fireEvent.change(input, { target: { value: "Write spec p2 tomorrow" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(calls).toHaveLength(1));
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const pad = (value: number) => String(value).padStart(2, "0");
    expect(calls[0]).toEqual({
      projectId: PROJECT.id,
      title: "Write spec",
      priority: "high",
      dueDate: `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`,
    });
  });

  it("keeps plain titles unchanged", async () => {
    const { slot, calls } = setup();
    const input = slot.getByLabelText("New task title");
    fireEvent.change(input, { target: { value: "Plain title" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ projectId: PROJECT.id, title: "Plain title" });
  });
});
