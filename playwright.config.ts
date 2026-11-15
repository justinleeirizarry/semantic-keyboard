import { defineConfig } from "@playwright/test";

// Local by default; set PT1_URL to test a deployed copy.
const deployed = process.env.PT1_URL;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.pw.ts",
  timeout: 120_000,
  // muted: headless browsers still play sound
  use: { baseURL: deployed ?? "http://localhost:4173", viewport: { width: 1920, height: 1080 },
         launchOptions: { args: ["--mute-audio"] } },
  webServer: deployed ? undefined
    : { command: "pnpm build && pnpm preview --port 4173 --strictPort", url: "http://localhost:4173", timeout: 120_000 },
});
