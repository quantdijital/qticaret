import type { Page } from "@playwright/test"
import { dialogIssues } from "./support/dialog"
import { expect, pageHeading, test } from "./support/guard"
import { LIST_ROWS, RECORD_LINKS, pageActions } from "./support/nav"

// Docs/18 §9: the narrowest phone the panel is drawn for (adr/0094 §8: orders on a phone)
const PHONE = { width: 375, height: 812 }
// A finger's room (docs/18 §9)
const TOUCH = 44

/** The first order of the list (one of a stage: `?stage=`), its page opened; false when there is none. */
async function openFirstOrder(page: Page, stage?: string): Promise<boolean> {
  await page.goto(stage ? `/orders?stage=${stage}` : "/orders")
  await page.waitForLoadState("networkidle")
  const row = page
    .locator(LIST_ROWS)
    .filter({ has: page.locator("a") })
    .first()
  if ((await row.count()) === 0) {
    return false
  }
  // The row opens the order wherever it is tapped, not only on its number
  await row.locator("time").first().click()
  await expect(page).toHaveURL(/\/orders\/order_/)
  await expect(pageHeading(page)).toBeVisible()
  await page.waitForLoadState("networkidle")
  return true
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PHONE)
})

test("reads each order row at a glance on a phone", async ({ page, guard }) => {
  await page.goto("/orders")
  await page.waitForLoadState("networkidle")
  const row = page
    .locator(LIST_ROWS)
    .filter({ has: page.locator("a") })
    .first()
  test.skip((await row.count()) === 0, "no order in this database")
  // Number and time together, the customer by them; the stage and the total beside
  await expect(row.locator("a").first()).toHaveText(/^#\d+$/)
  await expect(row.locator("time").first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    PHONE.width
  )
  await guard.assertHealthy()
})

test("holds the order's actions in a bar at the screen's bottom", async ({ page, guard }) => {
  test.skip(!(await openFirstOrder(page)), "no order in this database")
  const bar = page.getByTestId("order-action-bar")
  await expect(bar).toBeVisible()
  // The header's buttons are left out: one "…" on the page, in the top bar (the slip's
  // printing is the square beside the next step, not a header button)
  await expect(page.getByRole("button", { name: "Diğer işlemler" })).toHaveCount(1)
  await expect(pageActions(page).getByRole("button", { name: "Yazdır" })).toHaveCount(0)
  // Held to the bottom while the page scrolls under it
  await page.mouse.wheel(0, 400)
  const box = await bar.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBeLessThanOrEqual(PHONE.height)
  expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBeGreaterThan(PHONE.height - 4)
  for (const button of await bar.getByRole("button").all()) {
    expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(TOUCH)
  }
  // The rest is "…" in the top bar: an action sheet from the bottom, on the screen
  await pageActions(page).getByRole("button", { name: "Diğer işlemler" }).click()
  const sheet = page.getByRole("dialog", { name: "Diğer işlemler" })
  await expect(sheet).toBeVisible()
  const sheetBox = await sheet.boundingBox()
  expect((sheetBox?.y ?? -1) >= 0).toBe(true)
  expect(Math.round((sheetBox?.y ?? 0) + (sheetBox?.height ?? 0))).toBeLessThanOrEqual(PHONE.height)
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    PHONE.width
  )
  await guard.assertHealthy()
})

test("ships from the bar in a dialog a finger can use", async ({ page, guard }) => {
  test.skip(!(await openFirstOrder(page, "to_ship")), "no order waiting to ship")
  const ship = page.getByTestId("order-action-bar").getByRole("button", { name: "Kargoya ver" })
  test.skip((await ship.count()) === 0, "this order cannot be shipped from here")
  await ship.click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await dialog.getByText("Takip bilgisi (isteğe bağlı)").click()
  const number = dialog.getByLabel("Takip numarası")
  await expect(number).toHaveAttribute("autocapitalize", "characters")
  await expect(number).toHaveAttribute("autocorrect", "off")
  await expect(dialog.getByLabel("Takip bağlantısı (https://…)")).toHaveAttribute(
    "inputmode",
    "url"
  )
  for (const field of [dialog.getByLabel("Kargo firması"), number]) {
    expect((await field.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(TOUCH)
  }
  for (const name of ["Vazgeç", "Kargoya ver"]) {
    const button = dialog.getByRole("button", { name, exact: true })
    expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(TOUCH)
  }
  expect(await dialogIssues(page)).toEqual([])
  // Nothing is shipped here
  await dialog.getByRole("button", { name: "Vazgeç", exact: true }).click()
  await expect(dialog).toBeHidden()
  await guard.assertHealthy()
})

// Each of the bar's menu dialogs fits the narrowest phone with its footer reachable
for (const action of ["Siparişi iptal et", "Para iadesi", "İade ya da değişim talebi aç"]) {
  test(`fits "${action}" on the narrowest phone`, async ({ page, guard }) => {
    await page.goto("/orders")
    await page.waitForLoadState("networkidle")
    const links = await page
      .locator(RECORD_LINKS)
      .evaluateAll((anchors) => anchors.slice(0, 10).map((anchor) => anchor.getAttribute("href")))
    let opened = false
    for (const href of links) {
      if (!href) {
        continue
      }
      await page.goto(href)
      await expect(pageHeading(page)).toBeVisible()
      await page.waitForLoadState("networkidle")
      // "…" in the top bar, an action sheet; an order with nothing more to do has none
      const more = pageActions(page).getByRole("button", { name: "Diğer işlemler" })
      if ((await more.count()) === 0) {
        continue
      }
      await more.click()
      const item = page
        .getByRole("dialog", { name: "Diğer işlemler" })
        .getByRole("button", { name: action })
      if ((await item.count()) > 0) {
        await item.click()
        opened = true
        break
      }
      await page.keyboard.press("Escape")
    }
    test.skip(!opened, `no order here offers "${action}"`)
    await expect(page.getByRole("dialog").or(page.getByRole("alertdialog"))).toBeVisible()
    expect(await dialogIssues(page)).toEqual([])
    await guard.assertHealthy()
  })
}
