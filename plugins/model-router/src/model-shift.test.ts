import { describe, expect, it } from "vitest";
import { shiftModel } from "./model-shift.js";

describe("shiftModel", () => {
  it("moves one step up and down the ladder", () => {
    expect(shiftModel("claude-code", "claude-sonnet-5-5", "up")).toEqual({
      kind: "switch",
      model: "claude-opus-5-5",
      name: "Opus 5.5",
    });
    expect(shiftModel("claude-code", "claude-fable-5-2", "down")).toEqual({
      kind: "switch",
      model: "claude-opus-5-5",
      name: "Opus 5.5",
    });
  });

  it("stops at both ends", () => {
    expect(shiftModel("claude-code", "claude-fable-5-2", "up")).toEqual({
      kind: "edge",
      name: "Fable 5.2",
    });
    expect(shiftModel("claude-code", "claude-haiku-5-5", "down")).toEqual({
      kind: "edge",
      name: "Haiku 5.5",
    });
  });

  it("ignores other providers and models outside the ladder", () => {
    expect(shiftModel("codex", "gpt-6-luna", "up")).toEqual({ kind: "unknown" });
    expect(shiftModel("claude-code", "claude-opus-5", "up")).toEqual({
      kind: "unknown",
    });
    expect(shiftModel(undefined, undefined, "up")).toEqual({ kind: "unknown" });
  });
});
