import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { test } from "@playwright/test"
import type { Page } from "@playwright/test"
import { mockControlPlane } from "./mock"
import type { Scenario } from "./scenarios"

/**
 * The screens the owner compares (stage one of the control plane's
 * redesign), each at 1440 / 1280 / 1024 / 820 / 768 / 390. `LOOK_ONLY`
 * and `LOOK_WIDTHS` (comma lists) narrow a run; `LOOK_TAG` names it.
 */

interface Shot {
  name: string
  path: string
  scenario: Scenario
  /** What to do once the page settled (open a dialog), before the picture. */
  act?: (page: Page) => Promise<void>
  /** A viewport picture (a dialog) rather than the full page. */
  viewport?: boolean
}

const SHOTS: Shot[] = [
  { name: "overview-busy", path: "/", scenario: "busy" },
  { name: "overview-healthy", path: "/", scenario: "healthy" },
  { name: "overview-empty", path: "/", scenario: "empty" },
  { name: "shops", path: "/tenants", scenario: "busy" },
  { name: "run-live", path: "/tenants/ten_kuzeybicakcilik?part=setup", scenario: "busy" },
  { name: "run-failed", path: "/tenants/ten_uludagkayak?part=setup", scenario: "busy" },
  { name: "wizard", path: "/tenants/new", scenario: "busy" },
  {
    name: "operations",
    path: "/tenants",
    scenario: "busy",
    viewport: true,
    act: async (page) => {
      await page
        .getByRole("button", { name: /işlem sürüyor|işlem yok/i })
        .first()
        .click({ timeout: 5000 })
    },
  },
  {
    name: "dialog-suspend",
    path: "/tenants/ten_mylarte",
    scenario: "busy",
    viewport: true,
    act: async (page) => {
      await page.getByRole("button", { name: "Askıya al" }).first().click({ timeout: 5000 })
      await page.getByRole("dialog").waitFor({ timeout: 5000 })
    },
  },
]

const WIDTHS = [1440, 1280, 1024, 820, 768, 390]
const list = (name: string) =>
  process.env[name]
    ?.split(",")
    .map((each) => each.trim())
    .filter(Boolean)
const only = list("LOOK_ONLY")
const widths = list("LOOK_WIDTHS")?.map(Number) ?? WIDTHS
const tag = process.env["LOOK_TAG"] ?? "after"
// The main checkout's `.playwright-mcp/` (git-ignored), also from a worktree
const repo = dirname(
  execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    encoding: "utf8",
  }).trim()
)
const out = process.env["LOOK_OUT"] ?? resolve(repo, ".playwright-mcp")

for (const shot of SHOTS.filter((each) => !only || only.includes(each.name))) {
  test(shot.name, async ({ page }) => {
    mkdirSync(out, { recursive: true })
    await mockControlPlane(page, shot.scenario)
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 })
      await page.goto(shot.path)
      await page.waitForLoadState("networkidle")
      // Skeletons gone: the page drew its data
      await page.waitForTimeout(400)
      try {
        await shot.act?.(page)
      } catch (error) {
        // The shot is still taken: what the page shows without the step is worth seeing
        test
          .info()
          .annotations.push({
            type: "act",
            description: `${shot.name} @${String(width)}: ${String(error)}`,
          })
      }
      await page.waitForTimeout(250)
      await page.screenshot({
        path: resolve(out, `ustpanel-${tag}-${shot.name}-${String(width)}.png`),
        fullPage: !shot.viewport,
      })
    }
  })
}
