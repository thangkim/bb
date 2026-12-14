import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    silent: "passed-only",
    name: "bb-plugin-voice-shortcut",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**"],
  },
});
