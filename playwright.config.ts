import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

process.env.ARCHIVE_E2E_PATH ||= resolve(".data", "e2e-" + randomUUID() + ".sqlite");
const baseURL = "http://127.0.0.1:4318";
export default defineConfig({
  testDir: "./test/browser",
  workers: 1,
  use: { baseURL, ...devices["Desktop Chrome"], channel: "chrome", trace: "retain-on-failure" },
  webServer: {
    command: "npm run start -- -p 4318",
    url: baseURL,
    timeout: 45_000,
    env: {
      ARCHIVE_LOCAL: "1", ARCHIVE_DATA_PATH: process.env.ARCHIVE_E2E_PATH,
      AMPLIFY_BACKEND_URL: "", MODEL_API_KEY: "", META_MODEL_API_KEY: "",
    },
  },
});
