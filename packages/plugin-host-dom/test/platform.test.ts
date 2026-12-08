import { expect, it } from "vitest";
import { isMacPlatform } from "../src/index.js";

it("recognises Apple platforms only", () => {
  for (const platform of ["MacIntel", "iPhone", "iPad", "iPod"]) {
    expect(isMacPlatform(platform)).toBe(true);
  }
  for (const platform of ["Win32", "Linux x86_64", ""]) {
    expect(isMacPlatform(platform)).toBe(false);
  }
});
