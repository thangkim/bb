import { describe, expect, it } from "vitest";
import { TelegramApiError } from "./contract.js";
import {
  createTelegramApi,
  truncateMessageText,
  type TelegramFetch,
} from "./telegram-api.js";

const TOKEN = "123456:SECRET-token";

interface Call {
  url: string;
  body: Record<string, unknown>;
}

function fakeFetch(
  responses: Array<{ status?: number; body: unknown } | Error>,
): { fetch: TelegramFetch; calls: Call[] } {
  const calls: Call[] = [];
  const queue = [...responses];
  const fetch: TelegramFetch = async (url, init) => {
    calls.push({
      url,
      body: JSON.parse(init.body) as Record<string, unknown>,
    });
    const next = queue.shift();
    if (!next) throw new Error("no response queued");
    if (next instanceof Error) throw next;
    return {
      status: next.status ?? 200,
      text: async () =>
        typeof next.body === "string" ? next.body : JSON.stringify(next.body),
    };
  };
  return { fetch, calls };
}

function ok(result: unknown) {
  return { body: { ok: true, result } };
}

describe("createTelegramApi", () => {
  it("calls getMe at the token URL", async () => {
    const { fetch, calls } = fakeFetch([ok({ id: 42, username: "bb_bot" })]);
    const api = createTelegramApi({ token: TOKEN, fetch });
    await expect(api.getMe()).resolves.toEqual({ id: "42", username: "bb_bot" });
    expect(calls[0]?.url).toBe(`https://api.telegram.org/bot${TOKEN}/getMe`);
  });

  it("sends getUpdates with offset, timeout and allowed_updates and parses updates", async () => {
    const { fetch, calls } = fakeFetch([
      ok([
        {
          update_id: 10,
          message: {
            message_id: 7,
            chat: { id: 555, type: "private" },
            from: { id: 555 },
            text: "yes",
            reply_to_message: { message_id: 5 },
          },
        },
        {
          update_id: 11,
          callback_query: {
            id: "cb1",
            from: { id: 555 },
            data: "opt:1",
            message: { message_id: 5, chat: { id: 555, type: "private" } },
          },
        },
        {
          update_id: 12,
          message: {
            message_id: 8,
            chat: { id: 555, type: "private" },
            from: { id: 555 },
          },
        },
      ]),
    ]);
    const api = createTelegramApi({ token: TOKEN, fetch });
    const updates = await api.getUpdates({
      offset: 3,
      timeoutSeconds: 30,
      signal: new AbortController().signal,
    });
    expect(calls[0]?.body).toEqual({
      offset: 3,
      timeout: 30,
      allowed_updates: ["message", "callback_query"],
    });
    expect(updates).toEqual([
      {
        updateId: 10,
        kind: "message",
        chat: { id: "555", type: "private" },
        fromUserId: "555",
        messageId: 7,
        text: "yes",
        replyToMessageId: 5,
      },
      {
        updateId: 11,
        kind: "callback",
        chat: { id: "555", type: "private" },
        fromUserId: "555",
        callbackQueryId: "cb1",
        messageId: 5,
        data: "opt:1",
      },
    ]);
  });

  it("advances the internal offset past dropped unsupported updates", async () => {
    const { fetch, calls } = fakeFetch([
      ok([{ update_id: 20, edited_message: {} }]),
      ok([]),
    ]);
    const api = createTelegramApi({ token: TOKEN, fetch });
    const signal = new AbortController().signal;
    await expect(
      api.getUpdates({ offset: 0, timeoutSeconds: 1, signal }),
    ).resolves.toEqual([]);
    await api.getUpdates({ offset: 0, timeoutSeconds: 1, signal });
    expect(calls[1]?.body.offset).toBe(21);
  });

  it("builds sendMessage with keyboard and reply parameters", async () => {
    const { fetch, calls } = fakeFetch([ok({ message_id: 99 })]);
    const api = createTelegramApi({ token: TOKEN, fetch });
    await expect(
      api.sendMessage({
        chatId: "555",
        text: "Pick",
        buttons: [[{ text: "A", callbackData: "a" }]],
        replyToMessageId: 4,
      }),
    ).resolves.toEqual({ messageId: 99 });
    expect(calls[0]?.body).toEqual({
      chat_id: "555",
      text: "Pick",
      reply_markup: { inline_keyboard: [[{ text: "A", callback_data: "a" }]] },
      reply_parameters: { message_id: 4, allow_sending_without_reply: true },
    });
    expect(calls[0]?.body).not.toHaveProperty("parse_mode");
  });

  it("truncates long text to 4096 characters with an ellipsis", async () => {
    const { fetch, calls } = fakeFetch([ok({ message_id: 1 })]);
    const api = createTelegramApi({ token: TOKEN, fetch });
    await api.sendMessage({ chatId: "1", text: "x".repeat(5000) });
    const text = calls[0]?.body.text;
    expect(typeof text === "string" && text.length).toBe(4096);
    expect(String(text).endsWith("…")).toBe(true);
    expect(truncateMessageText("short")).toBe("short");
  });

  it("edits message text and removes the keyboard", async () => {
    const { fetch, calls } = fakeFetch([ok(true)]);
    const api = createTelegramApi({ token: TOKEN, fetch });
    await api.editMessageText({ chatId: "1", messageId: 2, text: "done" });
    expect(calls[0]?.body).toEqual({
      chat_id: "1",
      message_id: 2,
      text: "done",
      reply_markup: { inline_keyboard: [] },
    });
  });

  it("answers callback queries", async () => {
    const { fetch, calls } = fakeFetch([ok(true)]);
    const api = createTelegramApi({ token: TOKEN, fetch });
    await api.answerCallbackQuery({ callbackQueryId: "cb", text: "Sent" });
    expect(calls[0]?.body).toEqual({ callback_query_id: "cb", text: "Sent" });
  });

  describe("error mapping", () => {
    async function failure(
      response: { status?: number; body: unknown } | Error,
    ): Promise<TelegramApiError> {
      const { fetch } = fakeFetch([response]);
      const api = createTelegramApi({ token: TOKEN, fetch });
      try {
        await api.getMe();
      } catch (error) {
        if (error instanceof TelegramApiError) return error;
        throw error;
      }
      throw new Error("expected failure");
    }

    it("maps 401 to unauthorized", async () => {
      const error = await failure({
        status: 401,
        body: { ok: false, error_code: 401, description: "Unauthorized" },
      });
      expect(error.code).toBe("unauthorized");
    });

    it("maps 409 to conflict", async () => {
      const error = await failure({
        status: 409,
        body: { ok: false, error_code: 409, description: "Conflict" },
      });
      expect(error.code).toBe("conflict");
    });

    it("maps 429 to rate_limited with retry_after", async () => {
      const error = await failure({
        status: 429,
        body: {
          ok: false,
          error_code: 429,
          description: "Too Many Requests: retry after 7",
          parameters: { retry_after: 7 },
        },
      });
      expect(error.code).toBe("rate_limited");
      expect(error.retryAfterSeconds).toBe(7);
    });

    it("maps other 4xx to bad_request", async () => {
      const error = await failure({
        status: 400,
        body: { ok: false, error_code: 400, description: "Bad Request" },
      });
      expect(error.code).toBe("bad_request");
    });

    it("maps 5xx and unparseable bodies to network", async () => {
      expect((await failure({ status: 502, body: "<html>" })).code).toBe(
        "network",
      );
    });

    it("maps fetch failures to network without leaking the token", async () => {
      const error = await failure(
        new Error(`connect failed https://api.telegram.org/bot${TOKEN}/getMe`),
      );
      expect(error.code).toBe("network");
      expect(error.message).not.toContain(TOKEN);
    });

    it("scrubs the token from Telegram descriptions", async () => {
      const error = await failure({
        status: 400,
        body: { ok: false, error_code: 400, description: `bad ${TOKEN}` },
      });
      expect(error.message).not.toContain(TOKEN);
    });

    it("rethrows the original error when the signal aborted", async () => {
      const controller = new AbortController();
      const abort = new DOMException("aborted", "AbortError");
      const { fetch } = fakeFetch([abort]);
      const api = createTelegramApi({ token: TOKEN, fetch });
      controller.abort();
      await expect(
        api.getUpdates({
          offset: 0,
          timeoutSeconds: 1,
          signal: controller.signal,
        }),
      ).rejects.toBe(abort);
    });
  });
});
