import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    silent: "passed-only",
    setupFiles: ["./test-setup.ts"],
    name: "bb-plugin-pane-layout",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["dist/**", "node_modules/**"],
  },
});
