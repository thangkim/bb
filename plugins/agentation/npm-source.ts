import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import type { Database } from "better-sqlite3";
import { z } from "zod";

export const PACKAGE_NAME = "agentation";
export const LATEST_URL = `https://registry.npmjs.org/${PACKAGE_NAME}/latest`;
export const REFRESH_INTERVAL_MS = 60 * 60 * 1000;

const TARBALL_ENTRY = "package/dist/index.js";
const MAX_MANIFEST_BYTES = 1_000_000;
const MAX_TARBALL_BYTES = 20_000_000;
const MAX_SOURCE_BYTES = 8_000_000;
const SUPPORTED_REQUIRES = new Set(["react", "react-dom", "react/jsx-runtime"]);
const REQUIRED_EXPORTS = ["Agentation", "loadAnnotations"] as const;

export const BUNDLE_MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS bundle (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version TEXT NOT NULL,
    source TEXT NOT NULL,
    checked_at INTEGER NOT NULL
  )`,
];

const manifestSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/),
  dist: z.object({
    tarball: z.url(),
    integrity: z.string().optional(),
    shasum: z.string().regex(/^[0-9a-f]{40}$/),
  }),
});

export interface LatestRelease {
  version: string;
  tarballUrl: string;
  integrity: string | null;
  shasum: string;
}

export function parseLatestRelease(value: unknown): LatestRelease {
  const manifest = manifestSchema.parse(value);
  const tarball = new URL(manifest.dist.tarball);
  if (tarball.protocol !== "https:" || tarball.host !== "registry.npmjs.org") {
    throw new Error(`Unexpected Agentation tarball host: ${tarball.host}`);
  }
  return {
    version: manifest.version,
    tarballUrl: tarball.href,
    integrity: manifest.dist.integrity ?? null,
    shasum: manifest.dist.shasum,
  };
}

export function verifyTarball(bytes: Buffer, release: LatestRelease): void {
  if (release.integrity !== null) {
    const match = /^sha512-(.+)$/.exec(release.integrity);
    if (match !== null) {
      const digest = createHash("sha512").update(bytes).digest("base64");
      if (digest !== match[1]) {
        throw new Error("Agentation tarball failed its integrity check");
      }
      return;
    }
  }
  const digest = createHash("sha1").update(bytes).digest("hex");
  if (digest !== release.shasum) {
    throw new Error("Agentation tarball failed its checksum");
  }
}

function readTarString(block: Buffer, start: number, length: number): string {
  const end = block.indexOf(0, start);
  return block
    .subarray(start, end === -1 || end > start + length ? start + length : end)
    .toString("utf8");
}

export function extractTarEntry(tar: Buffer, path: string): Buffer | null {
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      return null;
    }
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const size = Number.parseInt(readTarString(header, 124, 12).trim(), 8);
    if (!Number.isFinite(size) || size < 0) {
      throw new Error("Agentation tarball has a malformed entry");
    }
    const type = String.fromCharCode(header[156] ?? 0);
    const dataStart = offset + 512;
    const fullName = prefix.length > 0 ? `${prefix}/${name}` : name;
    if ((type === "0" || type === "\0") && fullName === path) {
      if (size > MAX_SOURCE_BYTES) {
        throw new Error("Agentation bundle is unexpectedly large");
      }
      return Buffer.from(tar.subarray(dataStart, dataStart + size));
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return null;
}

export function assertCompatibleSource(source: string): void {
  const required = new Set(
    [...source.matchAll(/\brequire\(\s*"([^"]+)"\s*\)/g)].map(
      (match) => match[1] ?? "",
    ),
  );
  for (const name of required) {
    if (!SUPPORTED_REQUIRES.has(name)) {
      throw new Error(`Agentation now requires unsupported module "${name}"`);
    }
  }
  if (/\bimport\s*\(/.test(source)) {
    throw new Error("Agentation now uses dynamic imports");
  }
  for (const name of REQUIRED_EXPORTS) {
    if (!new RegExp(`\\b${name}\\b`).test(source)) {
      throw new Error(`Agentation no longer exports ${name}`);
    }
  }
}

export function prepareSource(source: string): string {
  return source.replace(/^\/\/# sourceMappingURL=.*$/gm, "");
}

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer | SharedArrayBuffer>;
}>;

async function download(
  fetchImpl: FetchLike,
  url: string,
  maxBytes: number,
): Promise<Buffer> {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`Agentation download failed with HTTP ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > maxBytes) {
    throw new Error("Agentation download is unexpectedly large");
  }
  return bytes;
}

export async function fetchLatestRelease(
  fetchImpl: FetchLike,
): Promise<LatestRelease> {
  const bytes = await download(fetchImpl, LATEST_URL, MAX_MANIFEST_BYTES);
  return parseLatestRelease(JSON.parse(bytes.toString("utf8")));
}

export async function fetchReleaseSource(
  fetchImpl: FetchLike,
  release: LatestRelease,
): Promise<string> {
  const tarball = await download(
    fetchImpl,
    release.tarballUrl,
    MAX_TARBALL_BYTES,
  );
  verifyTarball(tarball, release);
  const entry = extractTarEntry(gunzipSync(tarball), TARBALL_ENTRY);
  if (entry === null) {
    throw new Error(`Agentation ${release.version} has no ${TARBALL_ENTRY}`);
  }
  const source = prepareSource(entry.toString("utf8"));
  assertCompatibleSource(source);
  return source;
}

export interface CachedBundle {
  version: string;
  source: string;
  checkedAt: number;
  updateError: string | null;
}

interface BundleRow {
  version: string;
  source: string;
  checked_at: number;
}

export interface BundleStoreOptions {
  db: Database;
  fetchImpl: FetchLike;
  now?: () => number;
  refreshIntervalMs?: number;
}

export interface BundleStore {
  get(args: { force: boolean }): Promise<CachedBundle>;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function createBundleStore(options: BundleStoreOptions): BundleStore {
  const { db, fetchImpl } = options;
  const now = options.now ?? Date.now;
  const interval = options.refreshIntervalMs ?? REFRESH_INTERVAL_MS;
  let inflight: Promise<CachedBundle> | null = null;

  const readRow = (): BundleRow | undefined =>
    db
      .prepare("SELECT version, source, checked_at FROM bundle WHERE id = 1")
      .get() as BundleRow | undefined;

  const writeRow = (
    version: string,
    source: string,
    checkedAt: number,
  ): void => {
    db.prepare(
      `INSERT INTO bundle (id, version, source, checked_at) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET version = excluded.version, source = excluded.source, checked_at = excluded.checked_at`,
    ).run(version, source, checkedAt);
  };

  const refresh = async (row: BundleRow | undefined): Promise<CachedBundle> => {
    try {
      const release = await fetchLatestRelease(fetchImpl);
      if (row !== undefined && row.version === release.version) {
        const checkedAt = now();
        writeRow(row.version, row.source, checkedAt);
        return {
          version: row.version,
          source: row.source,
          checkedAt,
          updateError: null,
        };
      }
      const source = await fetchReleaseSource(fetchImpl, release);
      const checkedAt = now();
      writeRow(release.version, source, checkedAt);
      return { version: release.version, source, checkedAt, updateError: null };
    } catch (cause) {
      if (row === undefined) {
        throw cause;
      }
      return {
        version: row.version,
        source: row.source,
        checkedAt: row.checked_at,
        updateError: errorMessage(cause),
      };
    }
  };

  return {
    async get({ force }) {
      const row = readRow();
      if (row !== undefined && !force && now() - row.checked_at < interval) {
        return {
          version: row.version,
          source: row.source,
          checkedAt: row.checked_at,
          updateError: null,
        };
      }
      inflight ??= refresh(row).finally(() => {
        inflight = null;
      });
      return inflight;
    },
  };
}
