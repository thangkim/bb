import { describe, expect, it, vi } from "vitest";
import {
  GoogleApiError,
  buildAuthUrl,
  colorIdFor,
  deleteEvent,
  exchangeCode,
  insertEvent,
  parseServiceAccountKey,
  serviceAccountAccessToken,
  signServiceAccountJwt,
  type FetchLike,
} from "./google.js";
import { createLedger } from "./ledger.js";

const client = { clientId: "id", clientSecret: "secret" };

function reply(status: number, body: unknown): ReturnType<FetchLike> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
}

describe("colors", () => {
  it("maps lanes to Google color ids", () => {
    expect(colorIdFor("P1")).toBe("11");
    expect(colorIdFor("P2")).toBe("6");
    expect(colorIdFor("other")).toBe("7");
  });
});

describe("buildAuthUrl", () => {
  it("asks for offline access and a consent screen", () => {
    const url = new URL(buildAuthUrl(client, "s1"));
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe("s1");
  });
});

describe("exchangeCode", () => {
  it("fails with a clear message when Google sends no refresh token", async () => {
    const fetcher: FetchLike = () => reply(200, { access_token: "a" });
    await expect(exchangeCode(fetcher, client, "code")).rejects.toThrow(
      /no refresh token/u,
    );
  });
});

describe("insertEvent", () => {
  it("sends color and batch tag", async () => {
    const fetcher = vi.fn<FetchLike>(() => reply(200, { id: "evt1" }));
    const id = await insertEvent(fetcher, "tok", "primary", {
      title: "QA skill",
      start: Date.UTC(2026, 11, 11, 3, 0),
      end: Date.UTC(2026, 11, 11, 4, 0),
      lane: "P2",
      batchId: "b1",
    });
    expect(id).toBe("evt1");
    const body = JSON.parse(fetcher.mock.calls[0]?.[1]?.body ?? "{}");
    expect(body.colorId).toBe("6");
    expect(body.extendedProperties.private.logToCalendarBatch).toBe("b1");
  });

  it("throws a typed error on failure", async () => {
    const fetcher: FetchLike = () => reply(403, { error: "forbidden" });
    await expect(
      insertEvent(fetcher, "tok", "primary", {
        title: "x",
        start: 0,
        end: 1,
        lane: "other",
        batchId: "b",
      }),
    ).rejects.toBeInstanceOf(GoogleApiError);
  });
});

describe("deleteEvent", () => {
  it("treats an already deleted event as done", async () => {
    expect(await deleteEvent(() => reply(404, {}), "tok", "primary", "e")).toBe(
      "missing",
    );
    expect(await deleteEvent(() => reply(204, {}), "tok", "primary", "e")).toBe(
      "deleted",
    );
  });
});

describe("ledger", () => {
  function memory() {
    const map = new Map<string, unknown>();
    return {
      get: async (key: string) => map.get(key),
      set: async (key: string, value: unknown) => {
        map.set(key, value);
      },
    };
  }

  it("finds the active batch for a date and the last active batch", async () => {
    const ledger = createLedger(memory());
    await ledger.add({ id: "a", date: "2026-12-10", createdAt: 1, eventIds: ["1"] });
    await ledger.add({ id: "b", date: "2026-12-11", createdAt: 2, eventIds: ["2"] });
    expect((await ledger.activeForDate("2026-12-10"))?.id).toBe("a");
    expect((await ledger.lastActive())?.id).toBe("b");
    await ledger.markReverted("b", 3);
    expect((await ledger.lastActive())?.id).toBe("a");
    expect(await ledger.activeForDate("2026-12-11")).toBeNull();
  });
});

describe("service account", () => {
  it("signs a verifiable JWT and exchanges it for a token", async () => {
    const { generateKeyPairSync, createVerify } = await import("node:crypto");
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const key = {
      client_email: "sa@example.iam.gserviceaccount.com",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    };
    const jwt = signServiceAccountJwt(key, 1_700_000_000_000);
    const [header, claims, signature] = jwt.split(".");
    const ok = createVerify("RSA-SHA256")
      .update(`${header}.${claims}`)
      .verify(publicKey, Buffer.from(signature ?? "", "base64url"));
    expect(ok).toBe(true);
    const decoded = JSON.parse(Buffer.from(claims ?? "", "base64url").toString());
    expect(decoded.iss).toBe(key.client_email);
    expect(decoded.exp - decoded.iat).toBe(3600);

    let sentBody = "";
    const fetcher = async (_url: string, init?: { body?: string }) => {
      sentBody = init?.body ?? "";
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: "tok" }),
        text: async () => "",
      };
    };
    expect(await serviceAccountAccessToken(fetcher, key, 1_700_000_000_000)).toBe("tok");
    expect(sentBody).toContain("jwt-bearer");
  });

  it("rejects a key file without a private key", () => {
    expect(() => parseServiceAccountKey('{"client_email":"a"}')).toThrow();
    expect(() => parseServiceAccountKey("nope")).toThrow();
  });
});
