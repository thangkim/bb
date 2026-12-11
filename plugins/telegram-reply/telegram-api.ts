import { EnvHttpProxyAgent, fetch as undiciFetch } from "undici";
import type { Dispatcher } from "undici";
import { z } from "zod";
import {
  TelegramApiError,
  type TelegramApi,
  type TelegramOutgoingMessage,
  type TelegramUpdate,
} from "./contract.js";

const DEFAULT_BASE_URL = "https://api.telegram.org";
const MAX_MESSAGE_LENGTH = 4096;
const ELLIPSIS = "…";

export type TelegramFetch = (
  url: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
    dispatcher?: Dispatcher;
  },
) => Promise<{ status: number; text(): Promise<string> }>;

export interface CreateTelegramApiArgs {
  token: string;
  fetch?: TelegramFetch;
  baseUrl?: string;
}

const envelopeSchema = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  description: z.string().optional(),
  error_code: z.number().optional(),
  parameters: z
    .object({ retry_after: z.number().optional() })
    .passthrough()
    .optional(),
});

const chatSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
  type: z.string(),
});

const userSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
});

const messageUpdateSchema = z.object({
  update_id: z.number().int(),
  message: z.object({
    message_id: z.number().int(),
    chat: chatSchema,
    from: userSchema,
    text: z.string(),
    reply_to_message: z.object({ message_id: z.number().int() }).optional(),
  }),
});

const callbackUpdateSchema = z.object({
  update_id: z.number().int(),
  callback_query: z.object({
    id: z.string(),
    from: userSchema,
    data: z.string(),
    message: z.object({ message_id: z.number().int(), chat: chatSchema }),
  }),
});

const updateEnvelopeSchema = z.object({ update_id: z.number().int() });
const meSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
  username: z.string().default(""),
});
const sentMessageSchema = z.object({ message_id: z.number().int() });

export function truncateMessageText(text: string): string {
  if (text.length <= MAX_MESSAGE_LENGTH) return text;
  let end = MAX_MESSAGE_LENGTH - ELLIPSIS.length;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end) + ELLIPSIS;
}

function parseUpdate(raw: unknown): TelegramUpdate | null {
  const message = messageUpdateSchema.safeParse(raw);
  if (message.success) {
    const { update_id, message: m } = message.data;
    return {
      updateId: update_id,
      kind: "message",
      chat: m.chat,
      fromUserId: m.from.id,
      messageId: m.message_id,
      text: m.text,
      replyToMessageId: m.reply_to_message?.message_id ?? null,
    };
  }
  const callback = callbackUpdateSchema.safeParse(raw);
  if (callback.success) {
    const { update_id, callback_query: q } = callback.data;
    return {
      updateId: update_id,
      kind: "callback",
      chat: q.message.chat,
      fromUserId: q.from.id,
      callbackQueryId: q.id,
      messageId: q.message.message_id,
      data: q.data,
    };
  }
  return null;
}

function fetchFailureCause(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause: unknown = error.cause;
  if (cause instanceof Error) {
    const code = "code" in cause ? String(cause.code) : cause.name;
    return `${error.message} (${code}: ${cause.message})`;
  }
  return error.message;
}

export function createTelegramApi(args: CreateTelegramApiArgs): TelegramApi {
  const { token } = args;
  const baseUrl = (args.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/u, "");
  const fetchImpl: TelegramFetch = args.fetch ?? undiciFetch;
  const usesDefaultFetch = args.fetch === undefined;
  let dispatcher: EnvHttpProxyAgent | null = null;
  let highestSeenUpdateId = Number.NEGATIVE_INFINITY;

  function scrub(text: string): string {
    return token.length === 0 ? text : text.split(token).join("***");
  }

  async function call(
    method: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    let status: number;
    let text: string;
    try {
      if (usesDefaultFetch) dispatcher ??= new EnvHttpProxyAgent();
      const response = await fetchImpl(`${baseUrl}/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {}),
        ...(dispatcher ? { dispatcher } : {}),
      });
      status = response.status;
      text = await response.text();
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new TelegramApiError(
        "network",
        scrub(`Telegram ${method} request failed: ${fetchFailureCause(error)}`),
      );
    }
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const envelope = envelopeSchema.safeParse(json);
    if (envelope.success && envelope.data.ok && status >= 200 && status < 300) {
      return envelope.data.result;
    }
    const description = envelope.success
      ? scrub(envelope.data.description ?? "")
      : "";
    const code = envelope.success
      ? (envelope.data.error_code ?? status)
      : status;
    const detail = description ? `: ${description}` : "";
    const message = `Telegram ${method} failed with ${code}${detail}`;
    if (code === 401) throw new TelegramApiError("unauthorized", message);
    if (code === 409) throw new TelegramApiError("conflict", message);
    if (code === 429) {
      throw new TelegramApiError(
        "rate_limited",
        message,
        envelope.success ? (envelope.data.parameters?.retry_after ?? null) : null,
      );
    }
    if (code >= 500 || !envelope.success) {
      throw new TelegramApiError("network", message);
    }
    throw new TelegramApiError("bad_request", message);
  }

  return {
    async getMe(signal) {
      const result = await call("getMe", {}, signal);
      const me = meSchema.parse(result);
      return { id: me.id, username: me.username };
    },

    async getUpdates({ offset, timeoutSeconds, signal }) {
      const effectiveOffset = Math.max(offset, highestSeenUpdateId + 1);
      const result = await call(
        "getUpdates",
        {
          offset: effectiveOffset,
          timeout: timeoutSeconds,
          allowed_updates: ["message", "callback_query"],
        },
        signal,
      );
      const raw = z.array(z.unknown()).parse(result);
      const updates: TelegramUpdate[] = [];
      for (const item of raw) {
        const envelope = updateEnvelopeSchema.safeParse(item);
        if (!envelope.success) continue;
        highestSeenUpdateId = Math.max(
          highestSeenUpdateId,
          envelope.data.update_id,
        );
        const update = parseUpdate(item);
        if (update) updates.push(update);
      }
      return updates;
    },

    async sendMessage(message: TelegramOutgoingMessage) {
      const body: Record<string, unknown> = {
        chat_id: message.chatId,
        text: truncateMessageText(message.text),
      };
      if (message.buttons && message.buttons.length > 0) {
        body.reply_markup = {
          inline_keyboard: message.buttons.map((row) =>
            row.map((button) => ({
              text: button.text,
              callback_data: button.callbackData,
            })),
          ),
        };
      }
      if (message.replyToMessageId !== undefined) {
        body.reply_parameters = {
          message_id: message.replyToMessageId,
          allow_sending_without_reply: true,
        };
      }
      const sent = sentMessageSchema.parse(await call("sendMessage", body));
      return { messageId: sent.message_id };
    },

    async editMessageText({ chatId, messageId, text }) {
      await call("editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text: truncateMessageText(text),
        reply_markup: { inline_keyboard: [] },
      });
    },

    async answerCallbackQuery({ callbackQueryId, text }) {
      await call("answerCallbackQuery", {
        callback_query_id: callbackQueryId,
        ...(text === undefined ? {} : { text }),
      });
    },
  };
}
