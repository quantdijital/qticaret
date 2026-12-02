import { defineConfig, devices } from "@playwright/test"

/**
 * The look harness (docs/18 "Üst panel: yönetim merkezi dili"): the
 * panel's dev server with no control plane behind it, every call answered
 * from fixtures (`mock.ts`), and full-page screenshots of the screens at
 * the owner's widths. Nothing signs in, nothing is written anywhere.
 *
 *   pnpm --filter @qticaret/control-plane-panel look            # every shot, every width
 *   LOOK_TAG=before LOOK_ONLY=overview-busy,shops LOOK_WIDTHS=1440,390 pnpm … look
 *
 * Shots go to `<repo>/.playwright-mcp/` (git-ignored) as
 * `ustpanel-<tag>-<shot>-<width>.png`; `LOOK_OUT` moves them.
 */
const port = process.env["LOOK_PORT"] ?? "5190"

export default defineConfig({
  testDir: ".",
  testMatch: /\.look\.ts$/,
  outputDir: "../.results/look",
  workers: 1,
  reporter: [["list"]],
  timeout: 300_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${port}`,
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    colorScheme: "light",
  },
  webServer: {
    command: "pnpm dev",
    cwd: "../..",
    // Nothing listens there: a call the fixtures miss fails at once rather than reaching a real control plane
    env: { CP_PANEL_PORT: port, CP_PANEL_BACKEND_URL: "http://127.0.0.1:9" },
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
