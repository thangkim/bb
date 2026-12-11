import {
  PluginCliError,
  cliCommand,
  defineCli,
  type BbPluginApi,
  type PluginThreadEventPayloads,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  PLUGIN_ID,
  TelegramApiError,
  type InteractionHandler,
  type InteractionResolution,
  type PendingInteraction,
  type TelegramApi,
  type TelegramOutgoingMessage,
  type TelegramUpdate,
} from "./contract.js";
import {
  createInteractionHandler,
  decodeCallback,
  interactionShortCode,
} from "./interactions.js";
import { notificationPreviewText, truncate } from "./notification-text.js";
import {
  PAIRING_TTL_MS,
  createShortCode,
  createTelegramReplyStore,
  type MessageRoute,
  type PollingState,
  type TelegramReplyStore,
} from "./store.js";
import { createTelegramApi } from "./telegram-api.js";

type ThreadResponse = PluginThreadEventPayloads["thread.idle"]["thread"];
type AlertKind = "pending-interaction" | "thread-error" | "turn-finished";
type NotificationLevel = "all" | "input-only" | "muted";

const PUSH_PLUGIN_ID = "push-notifications";
const DEFAULT_COALESCE_MS = 2_000;
const DEFAULT_POLL_TIMEOUT_SECONDS = 25;
const IDLE_WAIT_MS = 5_000;
const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 60_000;
const ALERT_SEND_ATTEMPTS = 3;
const ALERT_RETRY_BASE_MS = 2_000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1_000;
const TITLE_MAX_LENGTH = 120;
const BODY_MAX_LENGTH = 600;
const ROUTE_TEXT_MAX_LENGTH = 3_000;
const HELP_TEXT =
  "Send a message to answer the latest alert, or reply to an older alert to answer that one. For a question or approval, tap a button or send its number.";
const START_PATTERN = /^\/start(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?\s*$/u;
const FALLBACK_BODIES: Record<AlertKind, string> = {
  "pending-interaction": "Waiting for your input",
  "thread-error": "The thread hit an error",
  "turn-finished": "Finished and waiting for you",
};
const KIND_PRIORITY: readonly AlertKind[] = [
  "pending-interaction",
  "thread-error",
  "turn-finished",
];
const INPUT_ONLY_KINDS: ReadonlySet<AlertKind> = new Set([
  "pending-interaction",
  "thread-error",
]);

const threadLevelsSchema = z.object({
  threads: z.record(
    z.string(),
    z.object({ effective: z.enum(["all", "input-only", "muted"]) }),
  ),
});

const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

export interface TelegramReplyPluginOptions {
  coalesceMs?: number;
  createApi?: (token: string) => TelegramApi;
  createHandler?: (bb: BbPluginApi) => InteractionHandler;
  now?: () => number;
  pollTimeoutSeconds?: number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

interface PendingAlert {
  bodies: Map<AlertKind, string>;
  kinds: Set<AlertKind>;
  timer: ReturnType<typeof setTimeout>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function firstLine(text: string): string {
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return "";
}

function threadDisplayTitle(thread: ThreadResponse): string {
  const title = thread.title?.trim();
  if (title) return title;
  const fallback = thread.titleFallback?.trim();
  if (fallback) return fallback;
  return `Thread ${thread.id.slice(0, 8)}`;
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

function pickKind(kinds: ReadonlySet<AlertKind>): AlertKind | null {
  for (const kind of KIND_PRIORITY) {
    if (kinds.has(kind)) return kind;
  }
  return null;
}

function describeFailure(error: unknown): string {
  if (error instanceof TelegramApiError)
    return `${error.code}: ${error.message}`;
  return errorMessage(error);
}

export function createTelegramReplyPlugin(
  options: TelegramReplyPluginOptions = {},
) {
  return async function telegramReplyPlugin(bb: BbPluginApi): Promise<void> {
    const now = options.now ?? Date.now;
    const coalesceMs = options.coalesceMs ?? DEFAULT_COALESCE_MS;
    const pollTimeoutSeconds =
      options.pollTimeoutSeconds ?? DEFAULT_POLL_TIMEOUT_SECONDS;
    const sleep = options.sleep ?? defaultSleep;

    async function sendAlert(
      api: TelegramApi,
      message: TelegramOutgoingMessage,
    ): Promise<{ messageId: number }> {
      for (let attempt = 1; ; attempt += 1) {
        try {
          return await api.sendMessage(message);
        } catch (error) {
          const retryable =
            error instanceof TelegramApiError &&
            (error.code === "network" || error.code === "rate_limited");
          if (!retryable || attempt >= ALERT_SEND_ATTEMPTS) throw error;
          bb.log.warn(
            `Telegram alert send failed, retrying (${attempt}/${ALERT_SEND_ATTEMPTS}): ${error.message}`,
          );
          const waitMs =
            error.code === "rate_limited" && error.retryAfterSeconds !== null
              ? error.retryAfterSeconds * 1_000
              : attempt * ALERT_RETRY_BASE_MS;
          await sleep(waitMs, new AbortController().signal);
        }
      }
    }
    const createApi =
      options.createApi ?? ((token: string) => createTelegramApi({ token }));
    const handler = (
      options.createHandler ??
      ((host: BbPluginApi) =>
        createInteractionHandler(host.sdk.threads.interactions))
    )(bb);

    const settings = bb.settings.define({
      botToken: {
        type: "string",
        label: "Bot token",
        description:
          "Token from @BotFather for your private alert bot. Stored as a secret.",
        secret: true,
      },
      enabled: {
        type: "boolean",
        label: "Telegram alerts",
        description:
          "Send alerts to the paired Telegram chat and poll for replies.",
        default: true,
      },
      notifyFinished: {
        type: "boolean",
        label: "Notify when a turn finishes",
        description:
          "When off, only questions, approvals, and errors are sent.",
        default: true,
      },
    });
    const store: TelegramReplyStore = createTelegramReplyStore(
      bb.storage.kv,
      now,
    );

    const alerts = new Map<string, PendingAlert>();
    const inFlight = new Set<Promise<void>>();
    const ignoredChats = new Set<string>();
    let apiCache: { token: string; api: TelegramApi } | null = null;
    let running = false;
    let wake: (() => void) | null = null;

    function apiFor(token: string): TelegramApi {
      if (apiCache?.token !== token) {
        apiCache = { token, api: createApi(token) };
      }
      return apiCache.api;
    }

    settings.onChange(() => {
      wake?.();
    });

    async function configured(): Promise<{
      token: string | null;
      enabled: boolean;
      notifyFinished: boolean;
    }> {
      const values = await settings.get();
      const token = values.botToken?.trim();
      return {
        token: token ? token : null,
        enabled: values.enabled,
        notifyFinished: values.notifyFinished,
      };
    }

    async function setState(
      state: PollingState,
      lastError: string | null,
    ): Promise<void> {
      const previous = await store.getStatus();
      await store.setStatus({
        state,
        lastError,
        botUsername: previous?.botUsername ?? null,
      });
    }

    async function recordBotUsername(username: string): Promise<void> {
      const previous = await store.getStatus();
      await store.setStatus({
        state: previous?.state ?? "idle",
        lastError: previous?.lastError ?? null,
        botUsername: username,
      });
    }

    async function reply(
      api: TelegramApi,
      chatId: string,
      text: string,
      replyToMessageId?: number,
    ): Promise<void> {
      try {
        await api.sendMessage({
          chatId,
          text,
          ...(replyToMessageId === undefined ? {} : { replyToMessageId }),
        });
      } catch (error) {
        bb.log.warn(`Telegram reply failed: ${describeFailure(error)}`);
      }
    }

    async function threadTitle(threadId: string): Promise<string> {
      try {
        return threadDisplayTitle(await bb.sdk.threads.get({ threadId }));
      } catch {
        return `Thread ${threadId.slice(0, 8)}`;
      }
    }

    async function referencedThreadTitle(
      threadId: string,
    ): Promise<string | null> {
      try {
        return threadDisplayTitle(await bb.sdk.threads.get({ threadId }));
      } catch {
        return null;
      }
    }

    async function pushLevel(
      threadId: string,
    ): Promise<NotificationLevel | null> {
      try {
        const result = await bb.sdk.plugins.callRpc({
          pluginId: PUSH_PLUGIN_ID,
          method: "threadNotifications.list",
          input: { threadIds: [threadId] },
          outputSchema: threadLevelsSchema,
        });
        return result.threads[threadId]?.effective ?? null;
      } catch {
        return null;
      }
    }

    function schedule(threadId: string, kind: AlertKind, body: string): void {
      if (!running) return;
      const existing = alerts.get(threadId);
      if (existing) {
        existing.kinds.add(kind);
        existing.bodies.set(kind, body);
        return;
      }
      const timer = setTimeout(() => {
        const entry = alerts.get(threadId);
        alerts.delete(threadId);
        if (!entry || !running) return;
        const flush = flushThread(threadId, entry).catch((error: unknown) => {
          bb.log.error(
            `Telegram alert failed for thread ${threadId}: ${describeFailure(error)}`,
          );
        });
        inFlight.add(flush);
        void flush.finally(() => inFlight.delete(flush));
      }, coalesceMs);
      timer.unref?.();
      alerts.set(threadId, {
        bodies: new Map([[kind, body]]),
        kinds: new Set([kind]),
        timer,
      });
    }

    async function flushThread(
      threadId: string,
      entry: PendingAlert,
    ): Promise<void> {
      const config = await configured();
      const pairing = await store.getPairing();
      if (!config.enabled || config.token === null || pairing === null) return;
      let thread: ThreadResponse;
      try {
        thread = await bb.sdk.threads.get({ threadId });
      } catch {
        bb.log.info(`Alert skipped for ${threadId}: thread not found`);
        return;
      }
      if (
        thread.deletedAt !== null ||
        thread.archivedAt !== null
      ) {
        bb.log.info(`Alert skipped for ${threadId}: archived or deleted`);
        return;
      }
      const level = await pushLevel(threadId);
      if (level === "muted") {
        bb.log.info(`Alert skipped for ${threadId}: muted`);
        return;
      }
      const kinds = new Set(
        [...entry.kinds].filter((kind) => {
          if (kind === "turn-finished") {
            if (level === "input-only") return false;
            return config.notifyFinished;
          }
          return true;
        }),
      );
      let interaction: PendingInteraction | null = null;
      if (kinds.has("pending-interaction")) {
        const interactions = await bb.sdk.threads.interactions.list({
          threadId,
        });
        interaction =
          interactions.find((candidate) => candidate.status === "pending") ??
          null;
        if (!interaction) kinds.delete("pending-interaction");
      }
      if (kinds.has("turn-finished") && thread.status !== "idle") {
        kinds.delete("turn-finished");
      }
      if (kinds.has("thread-error") && thread.status !== "error") {
        kinds.delete("thread-error");
      }
      const kind = pickKind(kinds);
      if (kind === null) {
        bb.log.info(
          `Alert skipped for ${threadId}: no kind left from ${[...entry.kinds].join(",")} (level ${level}, status ${thread.status})`,
        );
        return;
      }
      bb.log.info(`Alert sent for ${threadId}: ${kind}`);
      const title = truncate(threadDisplayTitle(thread), TITLE_MAX_LENGTH);
      const api = apiFor(config.token);
      if (kind === "pending-interaction" && interaction) {
        const prompt = handler.describe(interaction);
        const text = `${title}\n\n${prompt.text}`;
        const sent = await sendAlert(api, {
          chatId: pairing.chatId,
          text,
          buttons: prompt.buttons,
        });
        await store.putRoute(sent.messageId, {
          threadId,
          interactionId: interaction.id,
          shortCode: interactionShortCode(interaction.id),
          text: truncate(text, ROUTE_TEXT_MAX_LENGTH),
        });
        return;
      }
      const preview = truncate(
        await notificationPreviewText(
          entry.bodies.get(kind) ?? "",
          referencedThreadTitle,
        ),
        BODY_MAX_LENGTH,
      );
      const text = `${title}\n\n${preview || FALLBACK_BODIES[kind]}`;
      const sent = await sendAlert(api, { chatId: pairing.chatId, text });
      await store.putRoute(sent.messageId, {
        threadId,
        interactionId: null,
        shortCode: createShortCode(),
        text,
      });
    }

    async function deliverToThread(
      api: TelegramApi,
      chatId: string,
      route: MessageRoute,
      update: Extract<TelegramUpdate, { kind: "message" }>,
    ): Promise<void> {
      const title = await threadTitle(route.threadId);
      try {
        await bb.sdk.threads.send({
          threadId: route.threadId,
          mode: "steer-if-active",
          input: [{ type: "text", text: update.text, mentions: [] }],
        });
      } catch (error) {
        await reply(
          api,
          chatId,
          `Could not send to ${title}: ${errorMessage(error)}`,
          update.messageId,
        );
        return;
      }
      await reply(api, chatId, `Sent to ${title}`, update.messageId);
    }

    async function interactionPending(route: MessageRoute): Promise<boolean> {
      if (route.interactionId === null) return false;
      const interactions = await bb.sdk.threads.interactions.list({
        threadId: route.threadId,
      });
      return interactions.some(
        (candidate) =>
          candidate.id === route.interactionId &&
          candidate.status === "pending",
      );
    }

    function resolutionText(resolution: InteractionResolution): string {
      if (resolution.kind === "resolved") return resolution.summary;
      return resolution.reason;
    }

    async function handleReplyMessage(
      api: TelegramApi,
      chatId: string,
      update: Extract<TelegramUpdate, { kind: "message" }>,
      replyToMessageId: number,
    ): Promise<void> {
      const route = await store.getRouteByMessage(replyToMessageId);
      if (route === null) {
        await reply(
          api,
          chatId,
          "That alert is too old to reply to.",
          update.messageId,
        );
        return;
      }
      if (route.interactionId !== null && (await interactionPending(route))) {
        const resolution = await handler.resolve({
          threadId: route.threadId,
          interactionId: route.interactionId,
          reply: { kind: "text", text: update.text },
        });
        bb.log.info(
          `Text reply for ${route.threadId} interaction ${route.interactionId}: ${resolution.kind}`,
        );
        if (resolution.kind === "resolved") {
          const title = await threadTitle(route.threadId);
          await api.editMessageText({
            chatId,
            messageId: replyToMessageId,
            text: `${route.text}\n\nSent to ${title}: ${resolutionText(resolution)}`,
          });
          await reply(api, chatId, `Sent to ${title}`, update.messageId);
          return;
        }
        await reply(api, chatId, resolutionText(resolution), update.messageId);
        return;
      }
      bb.log.info(`Message reply delivered to ${route.threadId}`);
      await deliverToThread(api, chatId, route, update);
    }

    async function handleCallback(
      api: TelegramApi,
      update: Extract<TelegramUpdate, { kind: "callback" }>,
    ): Promise<void> {
      const decoded = decodeCallback(update.data);
      const route =
        decoded === null ? null : await store.getRouteByCode(decoded.code);
      if (route === null || route.interactionId === null) {
        await api.answerCallbackQuery({
          callbackQueryId: update.callbackQueryId,
          text: "This alert is no longer active",
        });
        return;
      }
      const resolution = await handler.resolve({
        threadId: route.threadId,
        interactionId: route.interactionId,
        reply: { kind: "button", callbackData: update.data },
      });
      bb.log.info(
        `Button reply for ${route.threadId} interaction ${route.interactionId}: ${resolution.kind}`,
      );
      const outcome = resolutionText(resolution);
      await api.answerCallbackQuery({
        callbackQueryId: update.callbackQueryId,
        text: truncate(outcome, 180),
      });
      const title = await threadTitle(route.threadId);
      const suffix =
        resolution.kind === "resolved"
          ? `Sent to ${title}: ${outcome}`
          : outcome;
      await api.editMessageText({
        chatId: update.chat.id,
        messageId: update.messageId,
        text: `${route.text}\n\n${suffix}`,
      });
    }

    async function tryPair(
      api: TelegramApi,
      update: Extract<TelegramUpdate, { kind: "message" }>,
      code: string,
    ): Promise<void> {
      if (update.chat.type !== "private") return;
      if (!(await store.consumePairingCode(code))) return;
      await store.setPairing(update.chat.id, update.fromUserId);
      await reply(api, update.chat.id, "Paired", update.messageId);
    }

    function ignoreForeign(update: TelegramUpdate): void {
      const key = `${update.chat.id}:${update.fromUserId}`;
      if (ignoredChats.has(key)) return;
      ignoredChats.add(key);
      bb.log.debug(
        `Ignoring Telegram update from unpaired chat ${update.chat.id}`,
      );
    }

    async function handleUpdate(
      api: TelegramApi,
      update: TelegramUpdate,
    ): Promise<void> {
      const pairing = await store.getPairing();
      if (pairing === null) {
        if (update.kind !== "message") return ignoreForeign(update);
        const start = START_PATTERN.exec(update.text);
        const code = start?.[1];
        if (code === undefined) return ignoreForeign(update);
        await tryPair(api, update, code);
        return;
      }
      if (
        update.chat.id !== pairing.chatId ||
        update.fromUserId !== pairing.userId ||
        update.chat.type !== "private"
      ) {
        return ignoreForeign(update);
      }
      if (update.kind === "callback") {
        await handleCallback(api, update);
        return;
      }
      if (update.replyToMessageId !== null) {
        await handleReplyMessage(
          api,
          pairing.chatId,
          update,
          update.replyToMessageId,
        );
        return;
      }
      const target = await latestAlertTarget();
      if (target === null || update.text.trim().startsWith("/")) {
        await reply(api, pairing.chatId, HELP_TEXT, update.messageId);
        return;
      }
      await handleReplyMessage(api, pairing.chatId, update, target);
    }

    async function latestAlertTarget(): Promise<number | null> {
      const latest = await store.getLatestAlertIds();
      if (latest.interactionAlert !== null) {
        const route = await store.getRouteByMessage(latest.interactionAlert);
        if (route !== null && (await interactionPending(route))) {
          return latest.interactionAlert;
        }
      }
      return latest.alert;
    }

    async function park(signal: AbortSignal): Promise<void> {
      await new Promise<void>((resolve) => {
        const done = () => {
          wake = null;
          signal.removeEventListener("abort", done);
          resolve();
        };
        wake = done;
        if (signal.aborted) done();
        else signal.addEventListener("abort", done, { once: true });
      });
    }

    async function pollLoop(signal: AbortSignal): Promise<void> {
      let backoffMs = BACKOFF_START_MS;
      let lastCleanupAt = Number.NEGATIVE_INFINITY;
      let announcedFor: string | null = null;
      while (!signal.aborted) {
        const config = await configured();
        if (!config.enabled || config.token === null) {
          await setState("idle", null);
          await sleep(IDLE_WAIT_MS, signal);
          continue;
        }
        await store.syncTokenFingerprint(config.token);
        const api = apiFor(config.token);
        if (now() - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
          lastCleanupAt = now();
          await store.cleanupRoutes();
        }
        try {
          if (announcedFor !== config.token) {
            const me = await api.getMe(signal);
            await recordBotUsername(me.username);
            announcedFor = config.token;
          }
          await setState("running", null);
          const updates = await api.getUpdates({
            offset: await store.getOffset(),
            timeoutSeconds: pollTimeoutSeconds,
            signal,
          });
          backoffMs = BACKOFF_START_MS;
          let nextOffset = await store.getOffset();
          for (const update of updates) {
            try {
              await handleUpdate(api, update);
            } catch (error) {
              if (
                error instanceof TelegramApiError &&
                (error.code === "unauthorized" || error.code === "conflict")
              ) {
                throw error;
              }
              bb.log.warn(`Telegram update failed: ${describeFailure(error)}`);
            }
            nextOffset = Math.max(nextOffset, update.updateId + 1);
            await store.setOffset(nextOffset);
          }
        } catch (error) {
          if (signal.aborted) break;
          if (error instanceof TelegramApiError) {
            if (error.code === "unauthorized" || error.code === "conflict") {
              await setState(error.code, error.message);
              bb.log.warn(`Telegram polling stopped: ${error.code}`);
              announcedFor = null;
              await park(signal);
              continue;
            }
            if (error.code === "rate_limited") {
              await setState("backoff", error.message);
              await sleep((error.retryAfterSeconds ?? 1) * 1_000, signal);
              continue;
            }
          }
          const message = describeFailure(error);
          await setState("backoff", message);
          bb.log.warn(`Telegram polling failed, retrying: ${message}`);
          await sleep(backoffMs, signal);
          backoffMs = Math.min(backoffMs * 2, BACKOFF_MAX_MS);
        }
      }
    }

    async function settleAlerts(): Promise<void> {
      while (inFlight.size > 0) {
        await Promise.allSettled([...inFlight]);
      }
    }

    interface StatusView {
      enabled: boolean;
      tokenSet: boolean;
      botUsername: string | null;
      paired: boolean;
      polling: PollingState;
      lastError: string | null;
    }

    async function status(): Promise<StatusView> {
      const [config, pairing, stored] = await Promise.all([
        configured(),
        store.getPairing(),
        store.getStatus(),
      ]);
      return {
        enabled: config.enabled,
        tokenSet: config.token !== null,
        botUsername: stored?.botUsername ?? null,
        paired: pairing !== null,
        polling: running ? (stored?.state ?? "idle") : "stopped",
        lastError: stored?.lastError ?? null,
      };
    }

    function formatStatus(view: StatusView): string {
      return [
        `Enabled: ${view.enabled ? "yes" : "no"}`,
        `Token set: ${view.tokenSet ? "yes" : "no"}`,
        `Bot: ${view.botUsername === null ? "unknown" : `@${view.botUsername}`}`,
        `Paired: ${view.paired ? "yes" : "no"}`,
        `Polling: ${view.polling}`,
        `Last error: ${view.lastError ?? "none"}`,
      ].join("\n");
    }

    async function requireApi(): Promise<TelegramApi> {
      const config = await configured();
      if (config.token === null) {
        throw new PluginCliError("No bot token is set", {
          code: "token_missing",
          hint: "Run `bb plugin config telegram-reply set botToken <token>` with the token from @BotFather.",
        });
      }
      return apiFor(config.token);
    }

    bb.cli.register(
      defineCli({
        name: PLUGIN_ID,
        summary: "Get agent alerts in Telegram and reply from the lock screen",
        description:
          "Alerts go to one paired private chat. Reply to an alert message to answer the agent or send it a message.",
        commands: {
          status: cliCommand({
            summary: "Show token, pairing, and polling state",
            options: { json: JSON_OPTION },
            async run(input) {
              const view = await status();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify(view)
                  : formatStatus(view),
              };
            },
          }),
          pair: cliCommand({
            summary: "Mint a one-time code to pair a Telegram chat",
            description: `The code works for ${PAIRING_TTL_MS / 60_000} minutes. Send it to the bot from your private chat as /start <code>.`,
            options: { json: JSON_OPTION },
            async run(input) {
              const api = await requireApi();
              if ((await store.getPairing()) !== null) {
                throw new PluginCliError("A chat is already paired", {
                  code: "already_paired",
                  hint: "Run `bb telegram-reply unpair` first.",
                });
              }
              let username: string;
              try {
                username = (await api.getMe()).username;
              } catch (error) {
                throw new PluginCliError(
                  `Telegram rejected the bot token: ${describeFailure(error)}`,
                  { code: "bot_unreachable" },
                );
              }
              await recordBotUsername(username);
              const { code, expiresAt } = await store.mintPairingCode();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ code, botUsername: username, expiresAt })
                  : `Send /start ${code} to @${username}`,
              };
            },
          }),
          unpair: cliCommand({
            summary: "Forget the paired chat and any pending pairing code",
            options: { json: JSON_OPTION },
            async run(input) {
              await store.clearPairing();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ paired: false })
                  : "Unpaired",
              };
            },
          }),
          test: cliCommand({
            summary: "Send a test message to the paired chat",
            options: { json: JSON_OPTION },
            async run(input) {
              const api = await requireApi();
              const pairing = await store.getPairing();
              if (pairing === null) {
                throw new PluginCliError("No chat is paired", {
                  code: "not_paired",
                  hint: "Run `bb telegram-reply pair` and send the code to the bot.",
                });
              }
              try {
                await api.sendMessage({
                  chatId: pairing.chatId,
                  text: "bb Telegram alerts are working.\n\nReply to an alert to answer the agent.",
                });
              } catch (error) {
                throw new PluginCliError(
                  `Telegram send failed: ${describeFailure(error)}`,
                  { code: "send_failed" },
                );
              }
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ ok: true })
                  : "Test message sent",
              };
            },
          }),
        },
      }),
    );

    bb.events.on("interaction.pending", ({ thread }) => {
      schedule(thread.id, "pending-interaction", "");
    });
    bb.events.on("thread.idle", ({ thread, lastAssistantText }) => {
      schedule(thread.id, "turn-finished", lastAssistantText ?? "");
    });
    bb.events.on("thread.failed", ({ thread, error }) => {
      schedule(thread.id, "thread-error", firstLine(error ?? ""));
    });

    bb.background.service("telegram-poller", {
      async start(signal) {
        running = true;
        try {
          await pollLoop(signal);
        } finally {
          running = false;
          for (const entry of alerts.values()) clearTimeout(entry.timer);
          alerts.clear();
          await settleAlerts();
          await store.getStatus().then(async (stored) => {
            if (stored !== null) await setState("stopped", stored.lastError);
          });
        }
      },
    });
  };
}

export default createTelegramReplyPlugin();
