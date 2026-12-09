import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  expect: { timeout: 5_000 },
  use: { actionTimeout: 5_000, baseURL: "http://localhost:4173/", locale: "nb-NO", timezoneId: "Europe/Oslo" },
  webServer: { command: "node serve.js", url: "http://localhost:4173/", reuseExistingServer: true },
});
