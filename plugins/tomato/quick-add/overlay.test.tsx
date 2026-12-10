// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { makeProject, makeTask, rpcInput } from "../test-fixtures.js";
import { closeQuickAdd, openQuickAdd, pickDefaultProject } from "./overlay.js";

const app = await loadPluginApp(() => import("../app"));

afterEach(() => {
  act(() => closeQuickAdd());
  cleanup();
});

const first = makeProject({ id: "01HZZZZZZZZZZZZZZZZZZZZZP1", name: "Alpha" });
const linked = makeProject({
  id: "01HZZZZZZZZZZZZZZZZZZZZZP2",
  name: "Beta",
  prefix: "BET",
  linkedBbProjectId: "proj_bb",
});

function tomorrow(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function mount(
  projects = [first, linked],
  createTask: (input: unknown) => unknown = () => ({
    ok: true,
    task: makeTask(),
  }),
) {
  const overlay = app.appOverlays.find((entry) => entry.id === "quick-add");
  expect(overlay).toBeDefined();
  return renderSlot(
    { component: overlay!.component },
    {},
    {
      rpc: {
        listProjects: () => ({ projects }),
        listLabels: () => ({ labels: [] }),
        createTask,
      },
    },
  );
}

describe("quick add overlay", () => {
  it("creates a parsed task on Enter and closes", async () => {
    const slot = mount();
    act(() => openQuickAdd({ projectId: "proj_bb" }));
    const input = await screen.findByPlaceholderText("Task name");
    fireEvent.change(input, { target: { value: "Fix bug p1 tomorrow" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(
        slot.inspection.rpcCalls.filter(
          ({ method }) => method === "createTask",
        ),
      ).toHaveLength(1),
    );
    const call = slot.inspection.rpcCalls.find(
      ({ method }) => method === "createTask",
    );
    expect(rpcInput(call?.input)).toEqual({
      projectId: linked.id,
      title: "Fix bug",
      priority: "urgent",
      dueDate: tomorrow(),
    });
    await waitFor(() =>
      expect(screen.queryByPlaceholderText("Task name")).toBeNull(),
    );
  });

  it("does not submit an empty title and disables send", async () => {
    const slot = mount();
    act(() => openQuickAdd());
    const input = await screen.findByPlaceholderText("Task name");
    expect(
      (screen.getByLabelText("Add task") as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(input, { target: { value: "p1" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(
      slot.inspection.rpcCalls.some(({ method }) => method === "createTask"),
    ).toBe(false);
    expect(
      (screen.getByLabelText("Add task") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("closes an empty bar on Escape without confirmation", async () => {
    mount();
    act(() => openQuickAdd());
    const input = await screen.findByPlaceholderText("Task name");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByPlaceholderText("Task name")).toBeNull();
    expect(screen.queryByText("Discard unsaved changes?")).toBeNull();
  });

  it("asks before discarding typed text", async () => {
    mount();
    act(() => openQuickAdd());
    const input = await screen.findByPlaceholderText("Task name");
    fireEvent.change(input, { target: { value: "Draft task" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(await screen.findByText("Discard unsaved changes?")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByText("Discard unsaved changes?")).toBeNull(),
    );
    expect(screen.getByPlaceholderText("Task name")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Close"));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() =>
      expect(screen.queryByPlaceholderText("Task name")).toBeNull(),
    );
  });

  it("shows property buttons with parsed values once typing starts", async () => {
    mount();
    act(() => openQuickAdd({ projectId: "proj_bb" }));
    const input = await screen.findByPlaceholderText("Task name");
    expect(screen.queryByText("Date")).toBeNull();
    fireEvent.change(input, { target: { value: "Ship it p2" } });
    expect(screen.getByText("Date")).toBeDefined();
    expect(screen.getByText("P2")).toBeDefined();
    expect(screen.getByText("Labels")).toBeDefined();
    expect(screen.getByText("Beta")).toBeDefined();
    expect(
      (screen.getByLabelText("Add task") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("shows the error and stays open when creation fails", async () => {
    mount([first], () => ({
      ok: false,
      error: { code: "invalid", message: "Nope" },
    }));
    act(() => openQuickAdd());
    const input = await screen.findByPlaceholderText("Task name");
    fireEvent.change(input, { target: { value: "Task" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Nope")).toBeDefined();
    expect(screen.getByPlaceholderText("Task name")).toBeDefined();
  });

  it("keeps the bar open and clears on Cmd+Enter", async () => {
    mount();
    act(() => openQuickAdd());
    const input = (await screen.findByPlaceholderText(
      "Task name",
    )) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Task" } });
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    await waitFor(() => expect(input.value).toBe(""));
  });

  it("explains when there are no projects", async () => {
    mount([]);
    act(() => openQuickAdd());
    expect(
      await screen.findByText("Create a Tomato project first"),
    ).toBeDefined();
  });

  it("prefers the project linked to the bb project", () => {
    expect(pickDefaultProject([first, linked], "proj_bb")).toBe(linked);
    expect(pickDefaultProject([first, linked], null)).toBe(first);
    expect(pickDefaultProject([], null)).toBeNull();
  });
});
