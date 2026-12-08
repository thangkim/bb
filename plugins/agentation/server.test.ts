import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { bundleSchema } from "./agentation.js";
import { LATEST_URL, type FetchLike } from "./npm-source.js";
import { createAgentationServer } from "./server.js";

const SOURCE = `const r = require("react");
exports.Agentation = () => null;
exports.loadAnnotations = () => [];
`;

function tarball(content: string): Buffer {
  const header = Buffer.alloc(512);
  header.write("package/dist/index.js", 0, "utf8");
  header.write(
    `${content.length.toString(8).padStart(11, "0")}\0`,
    124,
    "ascii",
  );
  header.write("0", 156, "ascii");
  const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
  body.write(content, 0, "utf8");
  return gzipSync(Buffer.concat([header, body, Buffer.alloc(1024)]));
}

const bytes = tarball(SOURCE);
const fetchImpl: FetchLike = async (url) => {
  const body =
    url === LATEST_URL
      ? Buffer.from(
          JSON.stringify({
            version: "3.1.2",
            dist: {
              tarball:
                "https://registry.npmjs.org/agentation/-/agentation-3.1.2.tgz",
              integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
              shasum: createHash("sha1").update(bytes).digest("hex"),
            },
          }),
        )
      : bytes;
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () =>
      body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
  };
};

async function setup() {
  const { bb, harness } = createFakePluginHost({ pluginId: "agentation" });
  await createAgentationServer({ fetchImpl })(bb);
  const provider = harness.registrations.mentionProviders.find(
    (candidate) => candidate.id === "agentation",
  );
  if (provider === undefined) {
    throw new Error("Expected the agentation mention provider.");
  }
  return { harness, provider };
}

describe("agentation server", () => {
  it("serves the latest Agentation bundle from npm", async () => {
    const { harness } = await setup();
    const bundle = bundleSchema.parse(
      await harness.callRpc("bundle", { force: false }),
    );
    expect(bundle.version).toBe("3.1.2");
    expect(bundle.source).toBe(SOURCE);
    expect(bundle.updateError).toBeNull();
  });

  it("stores submitted feedback and resolves it as agent context", async () => {
    const { harness, provider } = await setup();
    const saved = (await harness.callRpc("save", {
      url: "http://localhost:5173/",
      title: "Home",
      output: "## Page Feedback\n\n1. make it green",
      count: 1,
    })) as { id: string };

    const resolved = await provider.resolve(saved.id);
    expect(resolved.context).toContain("make it green");
    expect(resolved.context).toContain('"Home" (http://localhost:5173/)');
    await expect(provider.resolve("missing")).rejects.toThrow(
      "no longer available",
    );
  });
});
