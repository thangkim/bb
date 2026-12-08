import { describe, expect, it } from "vitest";
import {
  fitReasoningLevel,
  resolveSelection,
  type CatalogModel,
  type CatalogProvider,
} from "./resolve-selection.js";
import { DEFAULT_TIER_TABLE } from "./tiers.js";

function model(name: string, levels = ["low", "medium", "high"]): CatalogModel {
  return {
    id: name,
    model: name,
    displayName: name,
    reasoningLevels: levels,
    defaultReasoningLevel: "medium",
  };
}

const CLAUDE: CatalogProvider = {
  providerId: "claude-code",
  displayName: "Claude Code",
  available: true,
  models: [
    model("claude-haiku-5-5"),
    model("claude-sonnet-5-5"),
    model("claude-opus-5-5"),
  ],
};
const CODEX: CatalogProvider = {
  providerId: "codex",
  displayName: "Codex",
  available: true,
  models: [model("gpt-5.6-luna"), model("gpt-6-luna"), model("gpt-5.6-terra")],
};

function resolve(
  overrides: Partial<Parameters<typeof resolveSelection>[0]> = {},
) {
  return resolveSelection({
    tier: "quick",
    table: DEFAULT_TIER_TABLE,
    catalog: [CLAUDE, CODEX],
    excludedModels: new Set(),
    lockedProviderId: null,
    ...overrides,
  });
}

describe("resolveSelection", () => {
  it("picks the first available entry of the tier", () => {
    expect(resolve()).toMatchObject({
      ok: true,
      tier: "quick",
      selection: {
        providerId: "claude-code",
        model: "claude-haiku-5-5",
        reasoningLevel: "low",
      },
    });
  });

  it("falls back to the next entry when a model is missing", () => {
    expect(
      resolve({
        catalog: [
          { ...CLAUDE, models: CLAUDE.models.slice(1) },
          CODEX,
        ],
      }),
    ).toMatchObject({
      ok: true,
      tier: "quick",
      selection: { providerId: "codex", model: "gpt-5.6-luna" },
    });
  });

  it("skips excluded models and moves to the nearest tier when a tier is fully excluded", () => {
    const result = resolve({
      excludedModels: new Set(["claude-code/claude-haiku-5-5", "codex/gpt-5.6-luna"]),
    });
    expect(result).toMatchObject({
      ok: true,
      requestedTier: "quick",
      tier: "standard",
      selection: { model: "claude-sonnet-5-5" },
    });
    expect(result.notes).toContain("every quick model is excluded by settings");
  });

  it("treats an unavailable provider like missing models", () => {
    expect(
      resolve({ catalog: [{ ...CLAUDE, available: false }, CODEX] }),
    ).toMatchObject({ ok: true, selection: { providerId: "codex" } });
  });

  it("keeps a thread on its provider when the tier has a model there", () => {
    expect(
      resolve({ tier: "review", lockedProviderId: "claude-code" }),
    ).toMatchObject({
      ok: true,
      tier: "review",
      selection: { providerId: "claude-code", model: "claude-opus-5-5" },
    });
    expect(resolve({ lockedProviderId: "codex" })).toMatchObject({
      ok: true,
      selection: { providerId: "codex", model: "gpt-5.6-luna" },
    });
  });

  it("offers a handoff when only another provider serves the tier", () => {
    const result = resolve({
      lockedProviderId: "codex",
      table: {
        ...DEFAULT_TIER_TABLE,
        quick: [DEFAULT_TIER_TABLE.quick[0]!],
      },
    });
    expect(result).toMatchObject({
      ok: false,
      handoff: { tier: "quick", selection: { providerId: "claude-code" } },
      fallback: { tier: "standard", selection: { providerId: "codex" } },
    });
  });

  it("fails when every model is excluded", () => {
    const all = [CLAUDE, CODEX].flatMap((provider) =>
      provider.models.map((entry) => `${provider.providerId}/${entry.model}`),
    );
    expect(resolve({ excludedModels: new Set(all) })).toMatchObject({
      ok: false,
      handoff: null,
      fallback: null,
    });
  });
});

describe("fitReasoningLevel", () => {
  it("keeps supported levels and steps down to the nearest supported one", () => {
    expect(fitReasoningLevel("high", model("m"))).toBe("high");
    expect(fitReasoningLevel("xhigh", model("m"))).toBe("high");
    expect(fitReasoningLevel("minimal", model("m"))).toBe("low");
    expect(fitReasoningLevel("anything", model("m", []))).toBe("medium");
  });
});
