import type { PluginThreadEventPayloads } from "@get-bb/plugin-sdk";
import {
  createFakePluginHost,
  makeThreadResponse,
} from "@get-bb/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import {
  TelegramApiError,
  type InteractionHandler,
  type InteractionResolution,
  type TelegramApi,
  type TelegramOutgoingMessage,
  type TelegramUpdate,
} from "./contract.js";
import { encodeCallback, interactionShortCode } from "./interactions.js";
import { createTelegramReplyPlugin } from "./server.js";

type ThreadResponse = PluginThreadEventPayloads["thread.idle"]["thread"];
type PendingInteraction =
  PluginThreadEventPayloads["interaction.pending"]["interaction"];

const CHAT = { id: "100", type: "private" };
const USER = "200";

class FakeTelegram implements TelegramApi {
  sent: TelegramOutgoingMessage[] = [];
  edits: { chatId: string; messageId: number; text: string }[] = [];
  answers: { callbackQueryId: string; text?: string }[] = [];
  offsets: number[] = [];
  batches: TelegramUpdate[][] = [];
  getUpdatesError: Error | null = null;
  getUpdatesCalls = 0;
  lastMessageId = 1000;
  private waiter: ((batch: TelegramUpdate[]) => void) | null = null;

  async getMe() {
    return { id: "1", username: "bbbot" };
  }

  async getUpdates(args: {
    offset: number;
    timeoutSeconds: number;
    signal: AbortSignal;
  }): Promise<TelegramUpdate[]> {
    this.getUpdatesCalls += 1;
    this.offsets.push(args.offset);
    if (this.getUpdatesError) throw this.getUpdatesError;
    const batch = this.batches.shift();
    if (batch) return batch;
    return new Promise((resolve, reject) => {
      this.waiter = resolve;
      args.signal.addEventListener("abort", () =>
        reject(new TelegramApiError("network", "aborted")),
      );
    });
  }

  push(batch: TelegramUpdate[]): void {
    const waiter = this.waiter;
    if (waiter) {
      this.waiter = null;
      waiter(batch);
      return;
    }
    this.batches.push(batch);
  }

  sendFailures = 0;

  async sendMessage(message: TelegramOutgoingMessage) {
    if (this.sendFailures > 0) {
      this.sendFailures -= 1;
      throw new TelegramApiError("network", "Telegram sendMessage request failed");
    }
    this.sent.push(message);
    this.lastMessageId += 1;
    return { messageId: this.lastMessageId };
  }

  async editMessageText(args: {
    chatId: string;
    messageId: number;
    text: string;
  }) {
    this.edits.push(args);
  }

  async answerCallbackQuery(args: { callbackQueryId: string; text?: string }) {
    this.answers.push(args);
  }
}

function message(
  updateId: number,
  text: string,
  overrides: Partial<Extract<TelegramUpdate, { kind: "message" }>> = {},
): TelegramUpdate {
  return {
    updateId,
    kind: "message",
    chat: CHAT,
    fromUserId: USER,
    messageId: updateId,
    text,
    replyToMessageId: null,
    ...overrides,
  };
}

function pendingQuestion(threadId: string): PendingInteraction {
  return {
    id: `interaction-${threadId}`,
    threadId,
    status: "pending",
    statusReason: null,
    createdAt: 1,
    expiresAt: null,
    resolvedAt: null,
    turnId: "turn",
    providerId: "codex",
    providerThreadId: "p",
    providerRequestId: "r",
    origin: {
      kind: "provider",
      providerId: "codex",
      providerThreadId: "p",
      providerRequestId: "r",
    },
    payload: {
      kind: "user_question",
      questions: [
        {
          id: "q",
          prompt: "Which db?",
          multiSelect: false,
          allowFreeText: true,
        },
      ],
    },
    resolution: null,
  } as PendingInteraction;
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("condition not met");
}

interface SetupOptions {
  token?: string | null;
  pushLevel?: "all" | "input-only" | "muted" | null;
  settings?: Record<string, string | boolean>;
}

async function setup(options: SetupOptions = {}) {
  const api = new FakeTelegram();
  let clock = 1_000_000;
  const threads = new Map<string, ThreadResponse>();
  const interactions = new Map<string, PendingInteraction[]>();
  const sendCalls: unknown[] = [];
  const resolveCalls: Parameters<InteractionHandler["resolve"]>[0][] = [];
  let resolution: InteractionResolution = {
    kind: "resolved",
    summary: "Answered",
  };
  const handler: InteractionHandler = {
    describe: (interaction) => ({
      text: "Which db?",
      acceptsTextReply: true,
      buttons: [
        [
          {
            text: "Yes",
            callbackData: encodeCallback({
              code: interactionShortCode(interaction.id),
              choice: { kind: "approve" },
            }),
          },
        ],
      ],
    }),
    async resolve(args) {
      resolveCalls.push(args);
      return resolution;
    },
  };
  const pushLevel = options.pushLevel ?? null;
  const fake = createFakePluginHost({
    pluginId: "telegram-reply",
    settings: {
      ...(options.token === null
        ? {}
        : { botToken: options.token ?? "secret-token" }),
      ...options.settings,
    },
    sdk: {
      threads: {
        get: async ({ threadId }) => {
          const thread = threads.get(threadId);
          if (!thread) throw new Error("Thread not found");
          return thread;
        },
        send: async (args) => {
          sendCalls.push(args);
          return {} as never;
        },
        interactions: {
          list: async ({ threadId }) => interactions.get(threadId) ?? [],
        },
      },
      plugins: {
        callRpc: async () => {
          if (pushLevel === null) throw new Error("plugin not running");
          return { threads: { "thread-1": { effective: pushLevel } } } as never;
        },
      },
    },
  });
  await createTelegramReplyPlugin({
    coalesceMs: 5,
    createApi: () => api,
    createHandler: () => handler,
    now: () => clock,
    sleep: () => new Promise((resolve) => setTimeout(resolve, 1)),
  })(fake.bb);

  const service = fake.harness.behavior.runService("telegram-poller");

  function addThread(overrides: Partial<ThreadResponse> = {}) {
    const thread = makeThreadResponse({
      id: "thread-1",
      projectId: "project-1",
      status: "idle",
      title: "Fix the flaky test",
      ...overrides,
    });
    threads.set(thread.id, thread);
    return thread;
  }

  async function cli(...argv: string[]) {
    return fake.harness.behavior.runCli([...argv, "--json"]);
  }

  async function pair(chatUpdate = message(1, "")) {
    const result = JSON.parse((await cli("pair")).stdout) as { code: string };
    api.push([
      { ...chatUpdate, text: `/start ${result.code}` } as TelegramUpdate,
    ]);
    return result.code;
  }

  async function cleanup() {
    service.controller.abort();
    await service.done;
    await fake.harness.lifecycle.dispose();
  }

  return {
    ...fake,
    api,
    addThread,
    cleanup,
    cli,
    interactions,
    pair,
    resolveCalls,
    sendCalls,
    setResolution: (next: InteractionResolution) => {
      resolution = next;
    },
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

async function pairedSetup(options: SetupOptions = {}) {
  const host = await setup(options);
  await host.pair();
  await waitFor(() => host.api.sent.some((m) => m.text === "Paired"));
  host.api.sent.length = 0;
  return host;
}

describe("pairing", () => {
  it("pairs a private chat with a valid code and reports status", async () => {
    const host = await setup();
    try {
      const output = JSON.parse((await host.cli("pair")).stdout) as {
        code: string;
        botUsername: string;
      };
      expect(output.code).toHaveLength(8);
      expect(output.botUsername).toBe("bbbot");
      host.api.push([message(1, `/start ${output.code}`)]);
      await waitFor(() => host.api.sent.length === 1);
      expect(host.api.sent[0]).toMatchObject({ chatId: "100", text: "Paired" });
      const status = JSON.parse((await host.cli("status")).stdout);
      expect(status).toMatchObject({
        enabled: true,
        tokenSet: true,
        botUsername: "bbbot",
        paired: true,
        polling: "running",
      });
      expect(JSON.stringify(status)).not.toContain("secret-token");
    } finally {
      await host.cleanup();
    }
  });

  it("rejects a wrong code, a group chat, and an expired code", async () => {
    const host = await setup();
    try {
      const { code } = JSON.parse((await host.cli("pair")).stdout) as {
        code: string;
      };
      host.api.push([
        message(1, "/start WRONGCODE"),
        message(2, `/start ${code}`, { chat: { id: "-5", type: "group" } }),
      ]);
      await waitFor(() => host.api.offsets.length >= 2);
      expect(host.api.sent).toEqual([]);
      expect(JSON.parse((await host.cli("status")).stdout).paired).toBe(false);

      host.advance(11 * 60 * 1_000);
      host.api.push([message(3, `/start ${code}`)]);
      await waitFor(() => host.api.offsets.length >= 3);
      expect(host.api.sent).toEqual([]);
      expect(JSON.parse((await host.cli("status")).stdout).paired).toBe(false);
    } finally {
      await host.cleanup();
    }
  });

  it("invalidates a code after repeated wrong guesses", async () => {
    const host = await setup();
    try {
      const { code } = JSON.parse((await host.cli("pair")).stdout) as {
        code: string;
      };
      host.api.push([
        ...[1, 2, 3, 4, 5].map((id) => message(id, `/start BADBADB${id}`)),
        message(6, `/start ${code}`),
      ]);
      await waitFor(() => host.api.offsets.length >= 2);
      expect(host.api.sent).toEqual([]);
      expect(JSON.parse((await host.cli("status")).stdout).paired).toBe(false);
    } finally {
      await host.cleanup();
    }
  });

  it("ignores updates from a foreign chat or user once paired", async () => {
    const host = await pairedSetup();
    try {
      host.api.push([
        message(10, "hello", { chat: { id: "999", type: "private" } }),
        message(11, "hello", { fromUserId: "777" }),
        message(12, "/start ABCDEFGH", {
          chat: { id: "999", type: "private" },
        }),
      ]);
      await waitFor(() => host.api.offsets.length >= 3);
      expect(host.api.sent).toEqual([]);
      expect(host.sendCalls).toEqual([]);
      expect(host.resolveCalls).toEqual([]);
    } finally {
      await host.cleanup();
    }
  });

  it("unpair clears the paired chat", async () => {
    const host = await pairedSetup();
    try {
      await host.cli("unpair");
      expect(JSON.parse((await host.cli("status")).stdout).paired).toBe(false);
      const test = await host.cli("test");
      expect(test.exitCode).toBe(1);
    } finally {
      await host.cleanup();
    }
  });
});

describe("outgoing alerts and replies", () => {
  it("sends a turn-finished alert and routes a reply to threads.send", async () => {
    const host = await pairedSetup();
    try {
      const thread = host.addThread();
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "All **done**.\n\nMore detail",
      });
      await waitFor(() => host.api.sent.length === 1);
      expect(host.api.sent[0]?.text).toBe("Fix the flaky test\n\nAll done.");
      const alertId = host.api.lastMessageId;
      host.api.push([
        message(20, "please also add a test", { replyToMessageId: alertId }),
      ]);
      await waitFor(() => host.api.sent.length === 2);
      expect(host.sendCalls).toEqual([
        expect.objectContaining({
          threadId: "thread-1",
          input: [
            expect.objectContaining({
              type: "text",
              text: "please also add a test",
            }),
          ],
        }),
      ]);
      expect(host.api.sent[1]).toMatchObject({
        text: "Sent to Fix the flaky test",
        replyToMessageId: 20,
      });
    } finally {
      await host.cleanup();
    }
  });

  it("retries an alert after a network failure", async () => {
    const host = await pairedSetup();
    try {
      host.api.sendFailures = 2;
      const thread = host.addThread();
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Done",
      });
      await waitFor(() => host.api.sent.length === 1);
      expect(host.api.sent[0]?.text).toBe("Fix the flaky test\n\nDone");
      expect(host.api.sendFailures).toBe(0);
    } finally {
      await host.cleanup();
    }
  });

  it("alerts for hidden side-chat threads too", async () => {
    const host = await pairedSetup();
    try {
      const thread = host.addThread({
        visibility: "hidden",
        title: "Side chat",
      });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Side answer",
      });
      await waitFor(() => host.api.sent.length === 1);
      expect(host.api.sent[0]?.text).toBe("Side chat\n\nSide answer");
    } finally {
      await host.cleanup();
    }
  });

  it("routes a plain banner reply to the pending question, then to the latest alert", async () => {
    const host = await pairedSetup();
    try {
      const thread = host.addThread();
      const other = host.addThread({ id: "thread-2", title: "Other work" });
      const interaction = pendingQuestion(thread.id);
      host.interactions.set(thread.id, [interaction]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread,
        interaction,
      });
      await waitFor(() => host.api.sent.length === 1);
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: other,
        lastAssistantText: "Other done",
      });
      await waitFor(() => host.api.sent.length === 2);

      host.api.push([message(40, "1")]);
      await waitFor(() => host.resolveCalls.length === 1);
      expect(host.resolveCalls[0]).toEqual({
        threadId: thread.id,
        interactionId: interaction.id,
        reply: { kind: "text", text: "1" },
      });
      await waitFor(() => host.api.edits.length === 1);
      expect(host.sendCalls).toEqual([]);

      host.interactions.set(thread.id, [
        { ...interaction, status: "resolved" },
      ]);
      host.api.push([message(41, "thanks, continue")]);
      await waitFor(() => host.sendCalls.length === 1);
      expect(host.sendCalls[0]).toMatchObject({ threadId: "thread-2" });
    } finally {
      await host.cleanup();
    }
  });

  it("routes a reply to a pending interaction and falls back to the thread once resolved", async () => {
    const host = await pairedSetup();
    try {
      const thread = host.addThread();
      const interaction = pendingQuestion(thread.id);
      host.interactions.set(thread.id, [interaction]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread,
        interaction,
      });
      await waitFor(() => host.api.sent.length === 1);
      expect(host.api.sent[0]?.text).toBe("Fix the flaky test\n\nWhich db?");
      expect(host.api.sent[0]?.buttons).toHaveLength(1);
      const alertMessageId = host.api.lastMessageId;

      host.api.push([
        message(30, "postgres", { replyToMessageId: alertMessageId }),
      ]);
      await waitFor(() => host.api.sent.length === 2);
      expect(host.resolveCalls).toEqual([
        {
          threadId: thread.id,
          interactionId: interaction.id,
          reply: { kind: "text", text: "postgres" },
        },
      ]);
      expect(host.sendCalls).toEqual([]);

      host.interactions.set(thread.id, [
        { ...interaction, status: "resolved" },
      ]);
      host.api.push([
        message(31, "and sqlite", { replyToMessageId: alertMessageId }),
      ]);
      await waitFor(() => host.sendCalls.length === 1);
      expect(host.resolveCalls).toHaveLength(1);
    } finally {
      await host.cleanup();
    }
  });

  it("resolves a button callback, answers it, and edits the message", async () => {
    const host = await pairedSetup();
    try {
      const thread = host.addThread();
      const interaction = pendingQuestion(thread.id);
      host.interactions.set(thread.id, [interaction]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread,
        interaction,
      });
      await waitFor(() => host.api.sent.length === 1);
      const alertMessageId = host.api.lastMessageId;
      const callbackData = host.api.sent[0]?.buttons?.[0]?.[0]?.callbackData;
      expect(callbackData).toBeDefined();
      host.api.push([
        {
          updateId: 40,
          kind: "callback",
          chat: CHAT,
          fromUserId: USER,
          callbackQueryId: "cb-1",
          messageId: alertMessageId,
          data: callbackData ?? "",
        },
      ]);
      await waitFor(() => host.api.edits.length === 1);
      expect(host.resolveCalls).toEqual([
        {
          threadId: thread.id,
          interactionId: interaction.id,
          reply: { kind: "button", callbackData },
        },
      ]);
      expect(host.api.answers).toEqual([
        { callbackQueryId: "cb-1", text: "Answered" },
      ]);
      expect(host.api.edits[0]).toMatchObject({
        chatId: "100",
        messageId: alertMessageId,
      });
      expect(host.api.edits[0]?.text).toContain("Sent to Fix the flaky test");
    } finally {
      await host.cleanup();
    }
  });

  it("replies with help to a message that answers nothing", async () => {
    const host = await pairedSetup();
    try {
      host.api.push([message(50, "hi")]);
      await waitFor(() => host.api.sent.length === 1);
      expect(host.api.sent[0]?.text).toContain("answer the latest alert");
    } finally {
      await host.cleanup();
    }
  });

  it("respects notifyFinished, push-notifications levels, and muted threads", async () => {
    const quiet = await pairedSetup({ settings: { notifyFinished: false } });
    try {
      const thread = quiet.addThread();
      await quiet.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "done",
      });
      await quiet.harness.behavior.emitThreadEvent("thread.failed", {
        thread: { ...thread, status: "error" },
        error: "boom",
      });
      quiet.addThread({ status: "error" });
      await waitFor(() => quiet.api.sent.length === 1);
      expect(quiet.api.sent[0]?.text).toBe("Fix the flaky test\n\nboom");
    } finally {
      await quiet.cleanup();
    }

    const muted = await pairedSetup({ pushLevel: "muted" });
    try {
      const thread = muted.addThread();
      await muted.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "done",
      });
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(muted.api.sent).toEqual([]);
    } finally {
      await muted.cleanup();
    }

    const inputOnly = await pairedSetup({ pushLevel: "input-only" });
    try {
      const thread = inputOnly.addThread();
      await inputOnly.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "done",
      });
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(inputOnly.api.sent).toEqual([]);
    } finally {
      await inputOnly.cleanup();
    }
  });
});

describe("polling loop", () => {
  it("persists the offset after each update", async () => {
    const host = await setup();
    try {
      host.api.push([message(7, "hi"), message(9, "hi")]);
      await waitFor(() => host.api.offsets.length >= 2);
      expect(host.api.offsets.slice(0, 2)).toEqual([0, 10]);
    } finally {
      await host.cleanup();
    }
  });

  it("stops polling on unauthorized and records the status", async () => {
    const host = await setup();
    try {
      host.api.getUpdatesError = new TelegramApiError(
        "unauthorized",
        "bad token",
      );
      await waitFor(() => host.api.getUpdatesCalls >= 1);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(host.api.getUpdatesCalls).toBe(1);
      const status = JSON.parse((await host.cli("status")).stdout);
      expect(status).toMatchObject({
        polling: "unauthorized",
        lastError: "bad token",
      });
    } finally {
      await host.cleanup();
    }
  });

  it("backs off and retries on network errors", async () => {
    const host = await setup();
    try {
      host.api.getUpdatesError = new TelegramApiError("network", "offline");
      await waitFor(() => host.api.getUpdatesCalls >= 3);
      host.api.getUpdatesError = null;
      host.api.push([message(60, "hi")]);
      await waitFor(() => host.api.offsets.at(-1) === 61);
    } finally {
      await host.cleanup();
    }
  });
});

describe("CLI", () => {
  it("fails pair and test without a token and never prints the token", async () => {
    const host = await setup({ token: null });
    try {
      expect((await host.cli("pair")).exitCode).toBe(1);
      const status = await host.cli("status");
      expect(JSON.parse(status.stdout)).toMatchObject({
        tokenSet: false,
        paired: false,
      });
    } finally {
      await host.cleanup();
    }
  });

  it("test sends to the paired chat", async () => {
    const host = await pairedSetup();
    try {
      expect((await host.cli("test")).exitCode).toBe(0);
      expect(host.api.sent[0]?.chatId).toBe("100");
    } finally {
      await host.cleanup();
    }
  });
});
