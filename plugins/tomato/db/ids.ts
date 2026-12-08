import { randomBytes } from "node:crypto";
import { ULID_PATTERN } from "../shared/contract.js";

const ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

let lastUlidMs = -1;
let lastUlidRandom = 0n;

export function createUlid(now = Date.now()): string {
  let random: bigint;
  if (now === lastUlidMs) {
    random = lastUlidRandom + 1n;
  } else {
    random = 0n;
    for (const byte of randomBytes(10)) random = (random << 8n) | BigInt(byte);
  }
  lastUlidMs = now;
  lastUlidRandom = random;
  let value = (BigInt(now) << 80n) | random;

  let id = "";
  for (let index = 0; index < 26; index += 1) {
    id = ULID_ALPHABET[Number(value & 31n)] + id;
    value >>= 5n;
  }
  return id;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createOrValidateUlid(id: string | undefined): string {
  if (id === undefined) return createUlid();
  if (!ULID_PATTERN.test(id)) throw new Error(`Invalid ULID: ${id}`);
  return id;
}
