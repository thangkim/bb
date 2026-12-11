import type { PluginThreadEventPayloads } from "@get-bb/plugin-sdk";

export const PLUGIN_ID = "telegram-reply";

export type PendingInteraction =
  PluginThreadEventPayloads["interaction.pending"]["interaction"];

export interface TelegramButton {
  text: string;
  callbackData: string;
}

export interface TelegramOutgoingMessage {
  chatId: string;
  text: string;
  buttons?: TelegramButton[][];
  replyToMessageId?: number;
}

export interface TelegramChat {
  id: string;
  type: string;
}

export type TelegramUpdate =
  | {
      updateId: number;
      kind: "message";
      chat: TelegramChat;
      fromUserId: string;
      messageId: number;
      text: string;
      replyToMessageId: number | null;
    }
  | {
      updateId: number;
      kind: "callback";
      chat: TelegramChat;
      fromUserId: string;
      callbackQueryId: string;
      messageId: number;
      data: string;
    };

export interface TelegramApi {
  getMe(signal?: AbortSignal): Promise<{ id: string; username: string }>;
  getUpdates(args: {
    offset: number;
    timeoutSeconds: number;
    signal: AbortSignal;
  }): Promise<TelegramUpdate[]>;
  sendMessage(message: TelegramOutgoingMessage): Promise<{ messageId: number }>;
  editMessageText(args: {
    chatId: string;
    messageId: number;
    text: string;
  }): Promise<void>;
  answerCallbackQuery(args: {
    callbackQueryId: string;
    text?: string;
  }): Promise<void>;
}

export type TelegramApiErrorCode =
  | "unauthorized"
  | "conflict"
  | "rate_limited"
  | "network"
  | "bad_request";

export class TelegramApiError extends Error {
  override readonly name = "TelegramApiError";
  constructor(
    readonly code: TelegramApiErrorCode,
    message: string,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
  }
}

export interface InteractionPrompt {
  text: string;
  buttons: TelegramButton[][];
  acceptsTextReply: boolean;
}

export type InteractionReply =
  | { kind: "text"; text: string }
  | { kind: "button"; callbackData: string };

export type InteractionResolution =
  | { kind: "resolved"; summary: string }
  | { kind: "unsupported"; reason: string }
  | { kind: "stale"; reason: string };

export interface InteractionHandler {
  describe(interaction: PendingInteraction): InteractionPrompt;
  resolve(args: {
    threadId: string;
    interactionId: string;
    reply: InteractionReply;
  }): Promise<InteractionResolution>;
}
