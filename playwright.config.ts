import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.pw.ts",
  timeout: 120_000,
  use: { baseURL: "http://localhost:4173", viewport: { width: 1920, height: 1080 } },
  webServer: { command: "pnpm build && pnpm preview --port 4173 --strictPort", url: "http://localhost:4173", timeout: 120_000 },
});
