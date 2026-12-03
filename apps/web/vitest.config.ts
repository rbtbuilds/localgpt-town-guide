import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: ["node_modules/**", ".next/**", "tests-e2e/**"],
  },
  resolve: {
    alias: {
      "@": here,
      "@localgpt/db": path.resolve(here, "../../packages/db/types/database.ts"),
    },
  },
});
