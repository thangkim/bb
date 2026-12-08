import {
  createFakePluginHost,
  makeThreadResponse,
} from "@get-bb/plugin-sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import { threadUsageSchema, type ThreadUsage } from "./contract.js";
import tokenUsagePlugin from "./server.js";

interface FakeEventRow {
  id: string;
  seq: number;
  threadId: string;
  createdAt: number;
  type: "thread/tokenUsage/updated";
  scope: { kind: "turn"; turnId: string } | { kind: "thread" };
  data: unknown;
}

const hosts: ReturnType<typeof createFakePluginHost>[] = [];

afterEach(async () => {
  await Promise.all(
    hosts.splice(0).map((host) => host.harness.lifecycle.dispose()),
  );
});

function breakdown(input: number, output: number) {
  return {
    totalTokens: input + output,
    inputTokens: input,
    cachedInputTokens: 0,
    outputTokens: output,
    reasoningOutputTokens: 0,
  };
}

function usageEvent(
  seq: number,
  turnId: string,
  total: [number, number],
  last: [number, number],
): FakeEventRow {
  return {
    id: `evt-${seq}`,
    seq,
    threadId: "thr_1",
    createdAt: seq * 1_000,
    type: "thread/tokenUsage/updated",
    scope: { kind: "turn", turnId },
    data: {
      providerThreadId: "p1",
      tokenUsage: {
        total: breakdown(...total),
        last: breakdown(...last),
        modelContextWindow: 200_000,
      },
    },
  };
}

async function loadPlugin(initial: FakeEventRow[] = []) {
  const events = [...initial];
  const listCalls: { afterSeq?: string; limit?: string }[] = [];
  const host = createFakePluginHost({
    pluginId: "token-usage",
    sdk: {
      threads: {
        events: {
          list: async (args: {
            threadId: string;
            afterSeq?: string;
            limit?: string;
          }) => {
            listCalls.push({ afterSeq: args.afterSeq, limit: args.limit });
            const after = Number(args.afterSeq ?? "0");
            const limit = Number(args.limit ?? "100");
            return events
              .filter((row) => row.threadId === args.threadId)
              .filter((row) => row.seq > after)
              .slice(0, limit);
          },
        },
      },
    },
  });
  hosts.push(host);
  await tokenUsagePlugin(host.bb);

  async function get(threadId = "thr_1"): Promise<ThreadUsage> {
    return threadUsageSchema.parse(
      await host.harness.behavior.callRpc("usage.get", { threadId }),
    );
  }

  return {
    host,
    events,
    listCalls,
    get,
    async ping(threadId = "thr_1") {
      await host.harness.behavior.emitThreadEvent(
        "experimental_thread.events",
        {
          thread: makeThreadResponse({ id: threadId }),
          sequence: 1,
        },
      );
    },
  };
}

describe("token usage plugin", () => {
  it("records each turn as its usage event arrives and totals them", async () => {
    const { events, ping, get, host } = await loadPlugin();
    events.push(usageEvent(3, "turn-a", [300, 40], [300, 40]));
    await ping();
    events.push(usageEvent(9, "turn-b", [900, 100], [600, 60]));
    await ping();

    const view = await get();
    expect(view.turns.map((turn) => turn.usage.input)).toEqual([300, 600]);
    expect(view.turns.map((turn) => turn.usage.output)).toEqual([40, 60]);
    expect(view.total.input).toBe(900);
    expect(view.total.output).toBe(100);
    expect(
      host.harness.inspection.realtimeSignals.filter(
        (signal) => signal.channel === "usage.changed",
      ),
    ).toHaveLength(2);
  });

  it("keeps per-turn history after core prunes older usage events", async () => {
    const { events, ping, get } = await loadPlugin();
    events.push(usageEvent(3, "turn-a", [300, 40], [300, 40]));
    await ping();
    events.splice(
      0,
      events.length,
      usageEvent(9, "turn-b", [900, 100], [600, 60]),
    );
    await ping();

    const view = await get();
    expect(view.turns.map((turn) => turn.turnId)).toEqual(["turn-a", "turn-b"]);
  });

  it("only reads events newer than the stored cursor", async () => {
    const { events, ping, listCalls } = await loadPlugin();
    events.push(usageEvent(3, "turn-a", [300, 40], [300, 40]));
    await ping();
    await ping();
    expect(listCalls.map((call) => call.afterSeq)).toEqual(["0", "3"]);
  });

  it("reports usage from before recording as an earlier row", async () => {
    const { get } = await loadPlugin([
      usageEvent(40, "turn-z", [5_000, 500], [400, 50]),
    ]);
    const view = await get();
    expect(view.turns).toHaveLength(1);
    expect(view.earlier).toEqual({
      input: 4_600,
      output: 450,
      cached: 0,
      reasoning: 0,
    });
    expect(view.total.input).toBe(5_000);
  });

  it("pages through more events than one page", async () => {
    const rows = Array.from({ length: 130 }, (_, index) =>
      usageEvent(
        index + 1,
        `turn-${index + 1}`,
        [(index + 1) * 10, (index + 1) * 2],
        [10, 2],
      ),
    );
    const { get } = await loadPlugin(rows);
    const view = await get();
    expect(view.turns).toHaveLength(130);
    expect(view.total.input).toBe(1_300);
  });

  it("skips events that do not parse without losing later ones", async () => {
    const broken: FakeEventRow = {
      ...usageEvent(1, "turn-a", [1, 1], [1, 1]),
      data: { tokenUsage: "nope" },
    };
    const { get } = await loadPlugin([
      broken,
      usageEvent(2, "turn-b", [100, 10], [100, 10]),
    ]);
    const view = await get();
    expect(view.turns.map((turn) => turn.turnId)).toEqual(["turn-b"]);
  });

  it("forgets a thread when it is deleted", async () => {
    const { host, events, get } = await loadPlugin([
      usageEvent(1, "turn-a", [100, 10], [100, 10]),
    ]);
    expect((await get()).turns).toHaveLength(1);
    events.length = 0;
    await host.harness.behavior.emitThreadEvent("thread.deleted", {
      thread: makeThreadResponse({ id: "thr_1" }),
    });
    const view = await get();
    expect(view.turns).toEqual([]);
  });

  it("prints per-turn and total tokens from the CLI", async () => {
    const { host } = await loadPlugin([
      usageEvent(1, "turn-a", [300, 40], [300, 40]),
      usageEvent(2, "turn-b", [900, 100], [600, 60]),
    ]);
    const result = await host.harness.behavior.runCli([
      "show",
      "thr_1",
      "--json",
    ]);
    expect(result.exitCode).toBe(0);
    const parsed = threadUsageSchema.parse(JSON.parse(result.stdout));
    expect(parsed.turns).toHaveLength(2);
    expect(parsed.total.output).toBe(100);

    const text = await host.harness.behavior.runCli(["show", "thr_1"]);
    expect(text.stdout).toContain("Thread total");
  });

  it("requires a thread id outside a thread", async () => {
    const { host } = await loadPlugin();
    const result = await host.harness.behavior.runCli(["show"]);
    expect(result.exitCode).not.toBe(0);
  });
});
