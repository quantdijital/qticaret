import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { test } from "@playwright/test"
import type { Page } from "@playwright/test"
import { mockControlPlane } from "./mock"
import type { MockOptions } from "./mock"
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
  /** Who is signed in (default the owner). */
  role?: MockOptions["role"]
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
    name: "strip-suspend",
    path: "/tenants/ten_mylarte",
    scenario: "busy",
    viewport: true,
    act: async (page) => {
      // Stage two: risky actions sit in the header's "Tehlikeli işlemler" menu; the
      // suspension is asked in a strip under the header (docs/18 §7), no dialog
      await page.getByRole("button", { name: "Tehlikeli işlemler" }).click({ timeout: 5000 })
      await page.getByRole("menuitem", { name: "Askıya al" }).click({ timeout: 5000 })
      await page.getByRole("region", { name: /askıya alınıyor$/ }).waitFor({ timeout: 5000 })
    },
  },
]

// Stage two: the shop page in the states a staff member meets it
SHOTS.push(
  { name: "shop-healthy", path: "/tenants/ten_mylarte", scenario: "healthy" },
  { name: "shop-upgrade", path: "/tenants/ten_kuzeybicakcilik", scenario: "busy" },
  { name: "shop-failed-setup", path: "/tenants/ten_uludagkayak", scenario: "busy" },
  { name: "shop-bad-day", path: "/tenants/ten_mavikumas", scenario: "busy" },
  { name: "shop-closed", path: "/tenants/ten_datcabadem", scenario: "busy" },
  {
    name: "shop-readonly",
    path: "/tenants/ten_mavikumas",
    scenario: "busy",
    role: "readonly",
  },
  { name: "shop-infra", path: "/tenants/ten_kuzeybicakcilik?part=setup", scenario: "busy" },
  { name: "shop-plan", path: "/tenants/ten_mavikumas?part=plan", scenario: "busy" },
  {
    name: "shop-danger",
    path: "/tenants/ten_mylarte",
    scenario: "busy",
    viewport: true,
    act: async (page) => {
      await page.getByRole("button", { name: "Tehlikeli işlemler" }).click({ timeout: 5000 })
    },
  },
  // In-place editing (docs/18 §11): a charge open in its row from the address, the plan
  // changed where it is read, a limit's exception in its row, the command palette
  {
    name: "plan-charge-open",
    path: "/tenants/ten_mavikumas?part=plan&charge=chg_mavikumas_3",
    scenario: "busy",
  },
  {
    name: "plan-change",
    path: "/tenants/ten_mavikumas?part=plan",
    scenario: "busy",
    act: async (page) => {
      await page.getByRole("button", { name: "Plan değiştir" }).click({ timeout: 5000 })
      await page.getByRole("radio", { name: /Profesyonel/ }).click({ timeout: 5000 })
    },
  },
  {
    name: "plan-limit-open",
    path: "/tenants/ten_mavikumas?part=plan&limit=staff",
    scenario: "busy",
  },
  {
    name: "palette",
    path: "/tenants",
    scenario: "busy",
    viewport: true,
    act: async (page) => {
      await page.getByRole("button", { name: /Mağaza ara/ }).click({ timeout: 5000 })
      await page.getByRole("combobox").fill("ma")
      await page.getByRole("option").first().waitFor({ timeout: 5000 })
    },
  }
)

const WIDTHS = [1440, 1280, 1024, 820, 768, 390]
const list = (name: string) =>
  process.env[name]
    ?.split(",")
    .map((each) => each.trim())
    .filter(Boolean)
const only = list("LOOK_ONLY")
const widths = list("LOOK_WIDTHS")?.map(Number) ?? WIDTHS
const tag = process.env["LOOK_TAG"] ?? "after"
// Stage two's pictures are `ustpanel2-…` (LOOK_PREFIX); stage one's stay `ustpanel-…`
const prefix = process.env["LOOK_PREFIX"] ?? "ustpanel"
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
    await mockControlPlane(page, shot.scenario, { role: shot.role })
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
        test.info().annotations.push({
          type: "act",
          description: `${shot.name} @${String(width)}: ${String(error)}`,
        })
      }
      await page.waitForTimeout(250)
      await page.screenshot({
        path: resolve(out, `${prefix}-${tag}-${shot.name}-${String(width)}.png`),
        fullPage: !shot.viewport,
      })
    }
  })
}
