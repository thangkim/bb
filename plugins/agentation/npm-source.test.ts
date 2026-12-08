import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";
import {
  BUNDLE_MIGRATIONS,
  LATEST_URL,
  assertCompatibleSource,
  createBundleStore,
  extractTarEntry,
  parseLatestRelease,
  verifyTarball,
  type FetchLike,
} from "./npm-source.js";

function tarEntry(name: string, content: string): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, "utf8");
  header.write(
    `${content.length.toString(8).padStart(11, "0")}\0`,
    124,
    "ascii",
  );
  header.write("0", 156, "ascii");
  const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
  body.write(content, 0, "utf8");
  return Buffer.concat([header, body]);
}

function tarball(files: Record<string, string>): Buffer {
  return gzipSync(
    Buffer.concat([
      ...Object.entries(files).map(([name, content]) =>
        tarEntry(name, content),
      ),
      Buffer.alloc(1024),
    ]),
  );
}

const SOURCE = `"use client";
"use strict";
const React = require("react");
const { jsx } = require("react/jsx-runtime");
exports.Agentation = () => jsx("div", {});
exports.loadAnnotations = () => [];
${"//# source" + "MappingURL=index.js.map"}
`;

function release(version: string, bytes: Buffer) {
  return {
    version,
    dist: {
      tarball: `https://registry.npmjs.org/agentation/-/agentation-${version}.tgz`,
      integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
      shasum: createHash("sha1").update(bytes).digest("hex"),
    },
  };
}

function registry(versions: Record<string, string>, latest: () => string) {
  const calls: string[] = [];
  const tarballs = new Map(
    Object.entries(versions).map(([version, source]) => [
      version,
      tarball({
        "package/package.json": "{}",
        "package/dist/index.js": source,
      }),
    ]),
  );
  const fetchImpl: FetchLike = async (url) => {
    calls.push(url);
    const body = (() => {
      if (url === LATEST_URL) {
        const version = latest();
        return Buffer.from(
          JSON.stringify(
            release(version, tarballs.get(version) ?? Buffer.alloc(0)),
          ),
        );
      }
      const version = /agentation-(.+)\.tgz$/.exec(url)?.[1] ?? "";
      return tarballs.get(version) ?? Buffer.alloc(0);
    })();
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    };
  };
  return { fetchImpl, calls };
}

function openDb() {
  const db = new Database(":memory:");
  for (const statement of BUNDLE_MIGRATIONS) {
    db.exec(statement);
  }
  return db;
}

describe("npm source", () => {
  it("accepts only releases whose tarball lives on the npm registry", () => {
    const bytes = tarball({});
    expect(parseLatestRelease(release("3.1.2", bytes)).version).toBe("3.1.2");
    expect(() =>
      parseLatestRelease({
        ...release("3.1.2", bytes),
        dist: {
          ...release("3.1.2", bytes).dist,
          tarball: "https://evil.example/agentation.tgz",
        },
      }),
    ).toThrow("Unexpected Agentation tarball host");
    expect(() => parseLatestRelease({ version: "latest" })).toThrow();
  });

  it("rejects a tarball that does not match its integrity", () => {
    const bytes = tarball({ "package/dist/index.js": SOURCE });
    const parsed = parseLatestRelease(release("3.1.2", bytes));
    expect(() => verifyTarball(bytes, parsed)).not.toThrow();
    expect(() =>
      verifyTarball(Buffer.concat([bytes, Buffer.from("x")]), parsed),
    ).toThrow("integrity");
  });

  it("extracts one entry from a tar archive", () => {
    const tar = Buffer.concat([
      tarEntry("package/a.txt", "first"),
      tarEntry("package/dist/index.js", "second"),
      Buffer.alloc(1024),
    ]);
    expect(extractTarEntry(tar, "package/dist/index.js")?.toString()).toBe(
      "second",
    );
    expect(extractTarEntry(tar, "package/missing.js")).toBeNull();
  });

  it("refuses sources the page runtime cannot satisfy", () => {
    expect(() => assertCompatibleSource(SOURCE)).not.toThrow();
    expect(() =>
      assertCompatibleSource(`${SOURCE}\nrequire("lodash");`),
    ).toThrow('unsupported module "lodash"');
    expect(() =>
      assertCompatibleSource(`${SOURCE}\nimport("./chunk.js");`),
    ).toThrow("dynamic imports");
    expect(() =>
      assertCompatibleSource(`require("react");\nexports.Other = 1;`),
    ).toThrow("no longer exports");
  });
});

describe("bundle store", () => {
  it("downloads once, then serves the cache until the interval passes", async () => {
    let clock = 1_000;
    const { fetchImpl, calls } = registry({ "3.1.2": SOURCE }, () => "3.1.2");
    const store = createBundleStore({
      db: openDb(),
      fetchImpl,
      now: () => clock,
      refreshIntervalMs: 1000,
    });

    const first = await store.get({ force: false });
    expect(first).toMatchObject({ version: "3.1.2", updateError: null });
    expect(first.source).not.toContain("sourceMappingURL");
    expect(calls).toHaveLength(2);

    clock += 500;
    await store.get({ force: false });
    expect(calls).toHaveLength(2);

    clock += 600;
    const rechecked = await store.get({ force: false });
    expect(rechecked.version).toBe("3.1.2");
    expect(calls).toHaveLength(3);
  });

  it("installs a newer release as soon as npm publishes it", async () => {
    let latest = "3.1.2";
    const newer = SOURCE.replace("[]", "[1]");
    const { fetchImpl } = registry(
      { "3.1.2": SOURCE, "3.2.0": newer },
      () => latest,
    );
    const store = createBundleStore({ db: openDb(), fetchImpl });

    expect((await store.get({ force: false })).version).toBe("3.1.2");
    latest = "3.2.0";
    const updated = await store.get({ force: true });
    expect(updated.version).toBe("3.2.0");
    expect(updated.source).toContain("[1]");
    expect((await store.get({ force: false })).version).toBe("3.2.0");
  });

  it("keeps the last working version when an update is bad or unreachable", async () => {
    let latest = "3.1.2";
    let offline = false;
    const { fetchImpl } = registry(
      { "3.1.2": SOURCE, "4.0.0": `${SOURCE}\nrequire("lodash");` },
      () => latest,
    );
    const store = createBundleStore({
      db: openDb(),
      fetchImpl: (url, init) =>
        offline ? Promise.reject(new Error("offline")) : fetchImpl(url, init),
    });
    await store.get({ force: false });

    latest = "4.0.0";
    const rejected = await store.get({ force: true });
    expect(rejected.version).toBe("3.1.2");
    expect(rejected.updateError).toContain("unsupported module");

    offline = true;
    const unreachable = await store.get({ force: true });
    expect(unreachable.version).toBe("3.1.2");
    expect(unreachable.updateError).toBe("offline");
  });

  it("fails when nothing is cached and npm is unreachable", async () => {
    const store = createBundleStore({
      db: openDb(),
      fetchImpl: () => Promise.reject(new Error("offline")),
    });
    await expect(store.get({ force: false })).rejects.toThrow("offline");
  });

  it("shares one download between concurrent callers", async () => {
    const { fetchImpl, calls } = registry({ "3.1.2": SOURCE }, () => "3.1.2");
    const spy = vi.fn(fetchImpl);
    const store = createBundleStore({ db: openDb(), fetchImpl: spy });
    await Promise.all([
      store.get({ force: false }),
      store.get({ force: false }),
      store.get({ force: true }),
    ]);
    expect(calls).toHaveLength(2);
  });
});
