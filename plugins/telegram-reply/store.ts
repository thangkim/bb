import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PluginKvStorage } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const ROUTE_TTL_MS = 7 * 24 * 60 * 60 * 1_000;
export const PAIRING_TTL_MS = 10 * 60 * 1_000;
export const MAX_PAIRING_ATTEMPTS = 5;

const PAIRING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const SHORT_CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const PAIRING_CODE_LENGTH = 8;
const SHORT_CODE_LENGTH = 6;

const PAIRING_KEY = "paired";
const PENDING_PAIRING_KEY = "pairing-code";
const OFFSET_KEY = "offset";
const STATUS_KEY = "status";
const TOKEN_FINGERPRINT_KEY = "token-fingerprint";
const MESSAGE_ROUTE_PREFIX = "route:msg:";
const CODE_ROUTE_PREFIX = "route:code:";
const LATEST_ALERT_KEY = "latest:alert";
const LATEST_INTERACTION_ALERT_KEY = "latest:interaction-alert";
const messageIdSchema = z.number().int();

const pairingSchema = z.object({
  chatId: z.string().min(1),
  userId: z.string().min(1),
  pairedAt: z.number().int().nonnegative(),
});
const pendingPairingSchema = z.object({
  hash: z.string().length(64),
  expiresAt: z.number().int().nonnegative(),
  attempts: z.number().int().nonnegative(),
});
const offsetSchema = z.number().int().nonnegative();
export const pollingStateSchema = z.enum([
  "idle",
  "running",
  "backoff",
  "unauthorized",
  "conflict",
  "stopped",
]);
export type PollingState = z.infer<typeof pollingStateSchema>;
const statusSchema = z.object({
  state: pollingStateSchema,
  lastError: z.string().nullable(),
  botUsername: z.string().nullable(),
  at: z.number().int().nonnegative(),
});
export const routeSchema = z.object({
  threadId: z.string().min(1),
  interactionId: z.string().min(1).nullable(),
  shortCode: z.string().min(1),
  text: z.string(),
  createdAt: z.number().int().nonnegative(),
});

export type Pairing = z.infer<typeof pairingSchema>;
export type StoredStatus = z.infer<typeof statusSchema>;
export type MessageRoute = z.infer<typeof routeSchema>;
export type NewMessageRoute = Omit<MessageRoute, "createdAt">;

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function randomFrom(alphabet: string, length: number): string {
  const bytes = randomBytes(length);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export function normalizePairingCode(value: string): string {
  return value.trim().toUpperCase();
}

export function createShortCode(): string {
  return randomFrom(SHORT_CODE_ALPHABET, SHORT_CODE_LENGTH);
}

export function tokenFingerprint(token: string): string {
  return sha256(`telegram-reply:${token}`).toString("hex").slice(0, 16);
}

export interface TelegramReplyStore {
  getPairing(): Promise<Pairing | null>;
  setPairing(chatId: string, userId: string): Promise<Pairing>;
  clearPairing(): Promise<void>;
  mintPairingCode(): Promise<{ code: string; expiresAt: number }>;
  consumePairingCode(code: string): Promise<boolean>;
  getOffset(): Promise<number>;
  setOffset(offset: number): Promise<void>;
  getStatus(): Promise<StoredStatus | null>;
  setStatus(status: Omit<StoredStatus, "at">): Promise<void>;
  syncTokenFingerprint(token: string): Promise<boolean>;
  resetBotState(): Promise<void>;
  putRoute(messageId: number, route: NewMessageRoute): Promise<void>;
  getRouteByMessage(messageId: number): Promise<MessageRoute | null>;
  getRouteByCode(shortCode: string): Promise<MessageRoute | null>;
  getLatestAlertIds(): Promise<{
    alert: number | null;
    interactionAlert: number | null;
  }>;
  cleanupRoutes(): Promise<number>;
}

export function createTelegramReplyStore(
  kv: PluginKvStorage,
  now: () => number = Date.now,
): TelegramReplyStore {
  async function readParsed<T>(
    key: string,
    schema: z.ZodType<T>,
  ): Promise<T | null> {
    const parsed = schema.safeParse(await kv.get<unknown>(key));
    return parsed.success ? parsed.data : null;
  }

  async function readRoute(key: string): Promise<MessageRoute | null> {
    const route = await readParsed(key, routeSchema);
    if (route === null) return null;
    if (now() - route.createdAt > ROUTE_TTL_MS) {
      await kv.delete(key);
      return null;
    }
    return route;
  }

  return {
    getPairing: () => readParsed(PAIRING_KEY, pairingSchema),
    async setPairing(chatId, userId) {
      const pairing = { chatId, userId, pairedAt: now() };
      await kv.set(PAIRING_KEY, pairing);
      await kv.delete(PENDING_PAIRING_KEY);
      return pairing;
    },
    async clearPairing() {
      await kv.delete(PAIRING_KEY);
      await kv.delete(PENDING_PAIRING_KEY);
    },
    async mintPairingCode() {
      const code = randomFrom(PAIRING_ALPHABET, PAIRING_CODE_LENGTH);
      const expiresAt = now() + PAIRING_TTL_MS;
      await kv.set(PENDING_PAIRING_KEY, {
        hash: sha256(code).toString("hex"),
        expiresAt,
        attempts: 0,
      });
      return { code, expiresAt };
    },
    async consumePairingCode(code) {
      const pending = await readParsed(
        PENDING_PAIRING_KEY,
        pendingPairingSchema,
      );
      if (pending === null) return false;
      if (now() > pending.expiresAt) {
        await kv.delete(PENDING_PAIRING_KEY);
        return false;
      }
      const matches = timingSafeEqual(
        sha256(normalizePairingCode(code)),
        Buffer.from(pending.hash, "hex"),
      );
      if (matches) {
        await kv.delete(PENDING_PAIRING_KEY);
        return true;
      }
      if (pending.attempts + 1 >= MAX_PAIRING_ATTEMPTS) {
        await kv.delete(PENDING_PAIRING_KEY);
      } else {
        await kv.set(PENDING_PAIRING_KEY, {
          ...pending,
          attempts: pending.attempts + 1,
        });
      }
      return false;
    },
    async getOffset() {
      return (await readParsed(OFFSET_KEY, offsetSchema)) ?? 0;
    },
    async setOffset(offset) {
      await kv.set(OFFSET_KEY, offset);
    },
    getStatus: () => readParsed(STATUS_KEY, statusSchema),
    async setStatus(status) {
      await kv.set(STATUS_KEY, { ...status, at: now() });
    },
    async syncTokenFingerprint(token) {
      const fingerprint = tokenFingerprint(token);
      const stored = await kv.get<unknown>(TOKEN_FINGERPRINT_KEY);
      if (stored === fingerprint) return false;
      await kv.set(TOKEN_FINGERPRINT_KEY, fingerprint);
      if (stored === undefined) return false;
      await this.resetBotState();
      return true;
    },
    async resetBotState() {
      await kv.delete(PAIRING_KEY);
      await kv.delete(PENDING_PAIRING_KEY);
      await kv.delete(OFFSET_KEY);
      await kv.delete(STATUS_KEY);
    },
    async putRoute(messageId, route) {
      const stored: MessageRoute = { ...route, createdAt: now() };
      await kv.set(`${MESSAGE_ROUTE_PREFIX}${messageId}`, stored);
      await kv.set(`${CODE_ROUTE_PREFIX}${route.shortCode}`, stored);
      await kv.set(LATEST_ALERT_KEY, messageId);
      if (route.interactionId !== null) {
        await kv.set(LATEST_INTERACTION_ALERT_KEY, messageId);
      }
    },
    async getLatestAlertIds() {
      return {
        alert: await readParsed(LATEST_ALERT_KEY, messageIdSchema),
        interactionAlert: await readParsed(
          LATEST_INTERACTION_ALERT_KEY,
          messageIdSchema,
        ),
      };
    },
    getRouteByMessage: (messageId) =>
      readRoute(`${MESSAGE_ROUTE_PREFIX}${messageId}`),
    getRouteByCode: (shortCode) =>
      readRoute(`${CODE_ROUTE_PREFIX}${shortCode}`),
    async cleanupRoutes() {
      let removed = 0;
      const keys = [
        ...(await kv.list(MESSAGE_ROUTE_PREFIX)),
        ...(await kv.list(CODE_ROUTE_PREFIX)),
      ];
      for (const key of keys) {
        const route = await readParsed(key, routeSchema);
        if (route === null || now() - route.createdAt > ROUTE_TTL_MS) {
          await kv.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };
}
