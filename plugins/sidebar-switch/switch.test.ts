import { describe, expect, it } from "vitest";
import {
  PROJECTS_PROVIDER,
  THREADS_PROVIDER,
  providerForTab,
  tabForProvider,
} from "./switch";

describe("sidebar switch providers", () => {
  it("maps the bundled list to Threads and anything else to Projects", () => {
    expect(tabForProvider(THREADS_PROVIDER)).toBe("threads");
    expect(tabForProvider(PROJECTS_PROVIDER)).toBe("projects");
    expect(tabForProvider("__automatic__")).toBe("projects");
    expect(tabForProvider(null)).toBe("projects");
  });

  it("round-trips each tab through its provider", () => {
    expect(tabForProvider(providerForTab("projects"))).toBe("projects");
    expect(tabForProvider(providerForTab("threads"))).toBe("threads");
  });
});
