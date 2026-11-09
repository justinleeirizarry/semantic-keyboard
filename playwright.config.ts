import { defineConfig } from "@playwright/test";

// Local by default (builds and serves the app). Set PT1_URL to test a deployed copy instead, e.g.
//   PT1_URL=https://example.pages.dev npx playwright test
const deployed = process.env.PT1_URL;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.pw.ts",
  timeout: 120_000,
  // muted: the agent tests press hundreds of keys, and headless browsers still play sound through the speakers
  use: { baseURL: deployed ?? "http://localhost:4173", viewport: { width: 1920, height: 1080 },
         launchOptions: { args: ["--mute-audio"] } },
  webServer: deployed ? undefined
    : { command: "pnpm build && pnpm preview --port 4173 --strictPort", url: "http://localhost:4173", timeout: 120_000 },
});
