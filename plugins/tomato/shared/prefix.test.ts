import { describe, expect, it } from "vitest";
import { allocatePrefix, derivePrefix } from "./prefix.js";

describe("derivePrefix", () => {
  it("suggests initials for multi-word names and letters otherwise", () => {
    expect(derivePrefix("Tasks Plugin")).toBe("TP");
    expect(derivePrefix("Connect")).toBe("CON");
    expect(derivePrefix("home-lab v2")).toBe("HLV");
    expect(derivePrefix("2fa Rollout")).toBe("R");
    expect(derivePrefix("123")).toBe("");
    expect(derivePrefix("a b c d e f g h i j k l")).toHaveLength(10);
  });
});

describe("allocatePrefix", () => {
  it("keeps a free base and numbers a taken one within 10 characters", () => {
    expect(allocatePrefix("TP", new Set())).toBe("TP");
    expect(allocatePrefix("TP", new Set(["TP", "TP2"]))).toBe("TP3");
    expect(allocatePrefix("ABCDEFGHIJ", new Set(["ABCDEFGHIJ"]))).toBe(
      "ABCDEFGHI2",
    );
  });
});
