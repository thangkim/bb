import { describe, expect, it, vi } from "vitest";
import type { PendingInteraction } from "./contract.js";
import {
  createInteractionHandler,
  decodeCallback,
  encodeCallback,
  interactionShortCode,
  type InteractionSdk,
} from "./interactions.js";

function make(
  id: string,
  payload: unknown,
  status = "pending",
): PendingInteraction {
  return Object.assign(
    {
      id,
      threadId: "thr_1",
      status,
      turnId: "turn_1",
      providerId: "p",
      providerThreadId: "pt",
      providerRequestId: "pr",
      createdAt: 0,
      resolvedAt: null,
      statusReason: null,
      resolution: null,
    },
    { payload },
  ) as PendingInteraction;
}

function commandApproval(status = "pending"): PendingInteraction {
  return make(
    "int_cmd",
    {
      kind: "approval",
      subject: {
        kind: "command",
        itemId: "i",
        command: "rm -rf build",
        cwd: "/repo",
        actions: [],
        sessionGrant: {
          network: null,
          fileSystem: { read: [], write: ["/repo"] },
        },
      },
      reason: "cleanup",
      availableDecisions: ["allow_once", "allow_for_session", "deny"],
    },
    status,
  );
}

function permissionGrant(): PendingInteraction {
  return make("int_perm", {
    kind: "approval",
    subject: {
      kind: "permission_grant",
      itemId: "i",
      toolName: "fetch",
      permissions: {
        network: { enabled: true },
        fileSystem: { read: ["/a"], write: [] },
      },
    },
    reason: null,
    availableDecisions: ["allow_once", "deny"],
  });
}

function question(options: boolean, allowFreeText: boolean): PendingInteraction {
  return make("int_q", {
    kind: "user_question",
    questions: [
      {
        id: "q1",
        prompt: "Which db?",
        multiSelect: false,
        allowFreeText,
        ...(options
          ? {
              options: [
                { value: "pg", label: "Postgres" },
                { value: "sqlite", label: "SQLite", description: "local" },
              ],
            }
          : {}),
      },
    ],
  });
}

function fakeSdk(interaction: PendingInteraction) {
  const resolve = vi.fn(async () => interaction);
  const get = vi.fn(async () => interaction);
  const sdk: InteractionSdk = { get, resolve };
  return { sdk, resolve, get };
}

const ids = { threadId: "thr_1" };

describe("describe", () => {
  it("renders command approval with approve/deny buttons", () => {
    const prompt = createInteractionHandler(
      fakeSdk(commandApproval()).sdk,
    ).describe(commandApproval());
    expect(prompt.text).toContain("rm -rf build");
    expect(prompt.buttons[0]?.map((b) => b.text)).toEqual(["Approve", "Deny"]);
    expect(prompt.acceptsTextReply).toBe(true);
  });

  it("truncates huge plans", () => {
    const plan = make("int_plan", {
      kind: "approval",
      subject: {
        kind: "plan",
        itemId: "i",
        plan: "x".repeat(10000),
        planFilePath: null,
      },
      reason: null,
      availableDecisions: ["allow_once", "deny"],
    });
    const prompt = createInteractionHandler(fakeSdk(plan).sdk).describe(plan);
    expect(prompt.text.length).toBeLessThan(2000);
  });

  it("renders permission grant with Grant/Deny", () => {
    const grant = permissionGrant();
    const prompt = createInteractionHandler(fakeSdk(grant).sdk).describe(grant);
    expect(prompt.buttons[0]?.map((b) => b.text)).toEqual(["Grant", "Deny"]);
    expect(prompt.text).toContain("Network access");
  });

  it("renders question options and free text", () => {
    const q = question(true, true);
    const prompt = createInteractionHandler(fakeSdk(q).sdk).describe(q);
    expect(prompt.buttons.flat().map((b) => b.text)).toEqual([
      "Postgres",
      "SQLite",
    ]);
    expect(prompt.acceptsTextReply).toBe(true);
    expect(prompt.text).toContain("Which db?");
  });

  it("free-text-only question has no buttons", () => {
    const q = question(false, true);
    const prompt = createInteractionHandler(fakeSdk(q).sdk).describe(q);
    expect(prompt.buttons).toEqual([]);
    expect(prompt.acceptsTextReply).toBe(true);
  });

  it("forms point to bb and accept no reply", () => {
    const form = make("int_form", { kind: "plugin", title: "Fill in", data: {} });
    const prompt = createInteractionHandler(fakeSdk(form).sdk).describe(form);
    expect(prompt.text).toContain("Open bb to answer");
    expect(prompt.buttons).toEqual([]);
    expect(prompt.acceptsTextReply).toBe(false);
  });

  it("keeps callbackData within 64 bytes even for long ids", () => {
    const q = make("int_" + "z".repeat(200), {
      kind: "user_question",
      questions: [
        {
          id: "q",
          prompt: "p",
          multiSelect: false,
          allowFreeText: false,
          options: [1, 2, 3, 4].map((n) => ({
            value: `v${n}`,
            label: `L${n}`,
          })),
        },
      ],
    });
    const prompt = createInteractionHandler(fakeSdk(q).sdk).describe(q);
    expect(prompt.buttons.flat()).toHaveLength(4);
    for (const b of prompt.buttons.flat()) {
      expect(Buffer.byteLength(b.callbackData)).toBeLessThanOrEqual(64);
      expect(decodeCallback(b.callbackData)?.code).toBe(
        interactionShortCode(q.id),
      );
    }
  });
});

describe("callback codec", () => {
  it("round-trips choices", () => {
    for (const choice of [
      { kind: "approve" },
      { kind: "deny" },
      { kind: "option", index: 3 },
    ] as const) {
      const data = encodeCallback({ code: "abc123", choice });
      expect(decodeCallback(data)).toEqual({ code: "abc123", choice });
    }
  });

  it("rejects garbage", () => {
    expect(decodeCallback("x:abc:a")).toBeNull();
    expect(decodeCallback("i:abc:zz")).toBeNull();
    expect(() =>
      encodeCallback({ code: "a".repeat(17), choice: { kind: "deny" } }),
    ).toThrow();
  });
});

describe("resolve approvals", () => {
  it("approves with a button", async () => {
    const { sdk, resolve } = fakeSdk(commandApproval());
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_cmd",
      reply: {
        kind: "button",
        callbackData: encodeCallback({ code: "c", choice: { kind: "approve" } }),
      },
    });
    expect(result.kind).toBe("resolved");
    expect(resolve).toHaveBeenCalledWith({
      threadId: "thr_1",
      interactionId: "int_cmd",
      resolution: { decision: "allow_once", grantedPermissions: null },
    });
  });

  it.each(["yes", "OK", " Approve "])("text %j approves", async (text) => {
    const { sdk, resolve } = fakeSdk(commandApproval());
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_cmd",
      reply: { kind: "text", text },
    });
    expect(result.kind).toBe("resolved");
    expect(resolve).toHaveBeenCalledOnce();
  });

  it("text no denies", async () => {
    const { sdk, resolve } = fakeSdk(commandApproval());
    await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_cmd",
      reply: { kind: "text", text: "no" },
    });
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ resolution: { decision: "deny" } }),
    );
  });

  it("unrelated text on approval is unsupported", async () => {
    const { sdk, resolve } = fakeSdk(commandApproval());
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_cmd",
      reply: { kind: "text", text: "maybe later" },
    });
    expect(result.kind).toBe("unsupported");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("grants permissions with granted profile", async () => {
    const { sdk, resolve } = fakeSdk(permissionGrant());
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_perm",
      reply: { kind: "text", text: "grant" },
    });
    expect(result).toEqual({ kind: "resolved", summary: "Granted" });
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        resolution: {
          decision: "allow_once",
          grantedPermissions: {
            network: { enabled: true },
            fileSystem: { read: ["/a"], write: [] },
          },
        },
      }),
    );
  });
});

describe("resolve questions", () => {
  it("button picks option value", async () => {
    const { sdk, resolve } = fakeSdk(question(true, false));
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_q",
      reply: {
        kind: "button",
        callbackData: encodeCallback({
          code: "c",
          choice: { kind: "option", index: 1 },
        }),
      },
    });
    expect(result.kind).toBe("resolved");
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        resolution: {
          kind: "user_answer",
          answers: { q1: { selected: ["sqlite"] } },
        },
      }),
    );
  });

  it("text matching a label case-insensitively selects the option", async () => {
    const { sdk, resolve } = fakeSdk(question(true, true));
    await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_q",
      reply: { kind: "text", text: "postgres" },
    });
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        resolution: {
          kind: "user_answer",
          answers: { q1: { selected: ["pg"] } },
        },
      }),
    );
  });

  it("numeric reply selects by position", async () => {
    const { sdk, resolve } = fakeSdk(question(true, false));
    await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_q",
      reply: { kind: "text", text: "2" },
    });
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        resolution: {
          kind: "user_answer",
          answers: { q1: { selected: ["sqlite"] } },
        },
      }),
    );
  });

  it("free text becomes freeText answer", async () => {
    const { sdk, resolve } = fakeSdk(question(true, true));
    await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_q",
      reply: { kind: "text", text: "use duckdb" },
    });
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        resolution: {
          kind: "user_answer",
          answers: { q1: { selected: [], freeText: "use duckdb" } },
        },
      }),
    );
  });

  it("yes on a free-text question is an answer, not an approval", async () => {
    const { sdk, resolve } = fakeSdk(question(false, true));
    await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_q",
      reply: { kind: "text", text: "yes" },
    });
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        resolution: {
          kind: "user_answer",
          answers: { q1: { selected: [], freeText: "yes" } },
        },
      }),
    );
  });

  it("non-matching text without free text is unsupported", async () => {
    const { sdk, resolve } = fakeSdk(question(true, false));
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_q",
      reply: { kind: "text", text: "mysql" },
    });
    expect(result.kind).toBe("unsupported");
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe("stale and unsupported", () => {
  it("already resolved interaction is stale", async () => {
    const { sdk, resolve } = fakeSdk(commandApproval("resolved"));
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_cmd",
      reply: { kind: "text", text: "yes" },
    });
    expect(result.kind).toBe("stale");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("SDK error on resolve is stale", async () => {
    const { sdk, resolve } = fakeSdk(commandApproval());
    resolve.mockRejectedValueOnce(new Error("conflict"));
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_cmd",
      reply: { kind: "text", text: "yes" },
    });
    expect(result).toEqual({ kind: "stale", reason: "conflict" });
  });

  it("SDK error on get is stale", async () => {
    const { sdk, get } = fakeSdk(commandApproval());
    get.mockRejectedValueOnce(new Error("not found"));
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_cmd",
      reply: { kind: "text", text: "yes" },
    });
    expect(result.kind).toBe("stale");
  });

  it("forms are unsupported", async () => {
    const form = make("int_form", { kind: "plugin", title: "T", data: {} });
    const { sdk, resolve } = fakeSdk(form);
    const result = await createInteractionHandler(sdk).resolve({
      ...ids,
      interactionId: "int_form",
      reply: { kind: "text", text: "hi" },
    });
    expect(result.kind).toBe("unsupported");
    expect(resolve).not.toHaveBeenCalled();
  });
});
