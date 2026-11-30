import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "e2e",
  timeout: 60000,
  use: { baseURL: "http://127.0.0.1:43123", ...devices["Pixel 5"] },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:43123",
    reuseExistingServer: true,
    timeout: 120000,
  },
})
