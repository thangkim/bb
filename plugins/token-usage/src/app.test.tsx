// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { ThreadUsage, Usage } from "./contract.js";

const app = await loadPluginApp(() => import("./app"));

afterEach(cleanup);

function usage(input: number, output: number, cached = 0): Usage {
  return { input, output, cached, reasoning: 0 };
}

function view(overrides: Partial<ThreadUsage> = {}): ThreadUsage {
  return {
    threadId: "thread-1",
    turns: [
      {
        turnId: "turn-a",
        seq: 1,
        at: 1_000,
        usage: usage(12_345, 678),
        contextWindow: null,
      },
      {
        turnId: "turn-b",
        seq: 2,
        at: 2_000,
        usage: usage(2_000, 321),
        contextWindow: null,
      },
    ],
    earlier: usage(5_000, 100),
    total: usage(19_345, 1_099),
    ...overrides,
  };
}

function header() {
  const registration = app.threadHeaderActions[0];
  if (!registration) throw new Error("Expected the token usage header action");
  return registration;
}

const props = {
  threadId: "thread-1",
  projectId: "project-1",
  isCompactViewport: false,
};

function mount(rpcView: () => ThreadUsage) {
  const slot = renderSlot(header(), props, {
    rpc: { "usage.get": rpcView },
  });
  const ring = document.createElement("button");
  ring.setAttribute("aria-label", "Context window 42% used");
  slot.container.append(ring);
  return { slot, ring };
}

function openCard() {
  const card = document.createElement("div");
  card.className = "@container/context-window w-56";
  document.body.append(card);
  return card;
}

async function loaded(slot: ReturnType<typeof mount>["slot"]) {
  await waitFor(() =>
    expect(
      slot.inspection.rpcCalls.some((call) => call.method === "usage.get"),
    ).toBe(true),
  );
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("token usage in the context ring hover", () => {
  it("renders nothing in the header itself", async () => {
    const { slot } = mount(() => view());
    await loaded(slot);
    expect(slot.container.textContent).toBe("");
    expect(slot.queryByLabelText(/^Tokens:/)).toBeNull();
  });

  it("adds the thread totals to the context card when the ring is hovered", async () => {
    const { slot, ring } = mount(() => view());
    await loaded(slot);
    const card = openCard();
    fireEvent.pointerOver(ring);

    await waitFor(() => expect(card.textContent).toContain("Thread total"));
    expect(card.textContent).toContain("20,444");
    expect(card.textContent).toContain("19,345");
    expect(card.textContent).toContain("1,099");
  });

  it("waits for the card when it opens after the hover starts", async () => {
    const { slot, ring } = mount(() => view());
    await loaded(slot);
    fireEvent.pointerOver(ring);
    const card = openCard();

    await waitFor(() => expect(card.textContent).toContain("Thread total"));
  });

  it("shows cached input only when some was cached", async () => {
    const { slot, ring } = mount(() =>
      view({ total: usage(19_345, 1_099, 4_000) }),
    );
    await loaded(slot);
    const card = openCard();
    fireEvent.pointerOver(ring);

    await waitFor(() => expect(card.textContent).toContain("Cached input"));
    expect(card.textContent).toContain("4,000");
  });

  it("ignores a context ring that belongs to another pane", async () => {
    const { slot } = mount(() => view());
    await loaded(slot);
    const other = document.createElement("button");
    other.setAttribute("aria-label", "Context window 10% used");
    document.body.append(other);
    const card = openCard();
    fireEvent.pointerOver(other);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(card.textContent).toBe("");
  });

  it("adds nothing until the thread has recorded usage", async () => {
    const { slot, ring } = mount(() =>
      view({ turns: [], earlier: null, total: usage(0, 0) }),
    );
    await loaded(slot);
    const card = openCard();
    fireEvent.pointerOver(ring);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(card.textContent).toBe("");
  });

  it("refreshes the totals when usage changes for its own thread only", async () => {
    let current = view();
    const { slot, ring } = mount(() => current);
    await loaded(slot);
    const card = openCard();
    fireEvent.pointerOver(ring);
    await waitFor(() => expect(card.textContent).toContain("20,444"));

    current = view({ total: usage(25_000, 1_500) });
    await slot.behavior.emitRealtime("usage.changed", {
      threadId: "thread-2",
    });
    expect(card.textContent).toContain("20,444");

    await slot.behavior.emitRealtime("usage.changed", {
      threadId: "thread-1",
    });
    await waitFor(() => expect(card.textContent).toContain("26,500"));
  });
});

function mountOverlay(rpcView: () => ThreadUsage) {
  const registration = app.appOverlays[0];
  if (!registration) throw new Error("Expected the token usage overlay");
  return renderSlot(registration, {}, { rpc: { "usage.get": rpcView } });
}

function clickMessageAction(messageSeq: number) {
  const action = app.messageActions[0];
  if (!action) throw new Error("Expected the token usage message action");
  const button = document.createElement("button");
  button.setAttribute("aria-label", "Token usage");
  document.body.append(button);
  fireEvent.click(button);
  void action.run({
    threadId: "thread-1",
    message: {
      id: "m1",
      threadId: "thread-1",
      role: "assistant",
      text: "hello",
      sourceSeqEnd: messageSeq,
      experimental_messageSeq: messageSeq,
    },
    openPanel: () => false,
    composer: null,
  });
}

describe("turn usage popover", () => {
  it("shows the turn that contains the message and the full table", async () => {
    mountOverlay(() => view());
    clickMessageAction(2);

    expect(await screen.findByText("Turn #2")).toBeTruthy();
    expect(screen.getByText("Reasoning output")).toBeTruthy();
    expect(screen.getByText("#1")).toBeTruthy();
    expect(screen.getByText("Earlier")).toBeTruthy();
  });

  it("explains when a message has no recorded turn yet", async () => {
    mountOverlay(() => view());
    clickMessageAction(99);

    expect(
      await screen.findByText(/No usage recorded for this message/),
    ).toBeTruthy();
    expect(screen.getByText("#2")).toBeTruthy();
  });

  it("shows cache reuse and unavailable reasoning for the turn", async () => {
    mountOverlay(() => ({
      ...view(),
      turns: [
        {
          turnId: "turn-a",
          seq: 1,
          at: 1_000,
          usage: usage(1_000, 50, 750),
          contextWindow: null,
        },
      ],
    }));
    clickMessageAction(1);

    expect(await screen.findByText("75.0% reused")).toBeTruthy();
    expect(screen.getByText("Cache reads")).toBeTruthy();
    expect(screen.getByText("Unavailable")).toBeTruthy();
  });

  it("opens when the pointer rests on the message button and closes when it leaves", async () => {
    const registration = app.appOverlays[0];
    if (!registration) throw new Error("Expected the token usage overlay");
    const slot = renderSlot(
      registration,
      {},
      { rpc: { "usage.get": () => view() } },
    );
    const message = document.createElement("div");
    message.className = "group/message";
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Token usage");
    button.addEventListener("click", () => {
      const action = app.messageActions[0];
      void action?.run({
        threadId: "thread-1",
        message: {
          id: "m1",
          threadId: "thread-1",
          role: "assistant",
          text: "hello",
          sourceSeqEnd: 2,
          experimental_messageSeq: 2,
        },
        openPanel: () => false,
        composer: null,
      });
    });
    message.append(button);
    document.body.append(message);

    fireEvent.pointerOver(button, { pointerType: "mouse" });
    expect(await screen.findByText("Turn #2")).toBeTruthy();

    fireEvent.pointerOver(document.body, { pointerType: "mouse" });
    await waitFor(() => expect(screen.queryByText("Turn #2")).toBeNull());
    expect(slot.container.textContent).toBe("");
  });

  it("renders nothing until a message action is clicked", () => {
    const slot = mountOverlay(() => view());
    expect(slot.container.textContent).toBe("");
    expect(screen.queryByText("Turn #1")).toBeNull();
  });
});
