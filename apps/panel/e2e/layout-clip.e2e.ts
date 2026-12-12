import type { Page } from "@playwright/test"
import { expect, pageHeading, test } from "./support/guard"

// A desktop, a laptop, a tablet and a phone: the KPI row was cut at every one (2026-12-12)
const WIDTHS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 820, height: 1180 },
  { width: 390, height: 844 },
]
// The dashboard and every report: rows of KPI tiles with clipped, rounded corners
const PAGES = [
  "/",
  "/reports",
  "/reports/brands",
  "/reports/categories",
  "/reports/products",
  "/reports/customers",
  "/reports/daily",
  "/reports/finance",
  "/reports/marketing",
  "/reports/search",
  "/reports/stock",
]

/** The boxes in the page that hide part of what they hold. */
function clipped(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("#content *"))
      .filter((box) => {
        const style = getComputedStyle(box)
        return (
          /hidden|clip/.test(style.overflowY) &&
          box.clientHeight > 20 &&
          box.scrollHeight > box.clientHeight + 2
        )
      })
      .map(
        (box) =>
          `${box.tagName.toLowerCase()}.${box.className.slice(0, 60)} ${String(box.clientHeight)}/${String(box.scrollHeight)}`
      )
  )
}

/**
 * The page fills the window by growing its last card, never by shrinking the
 * others: a KPI row clips its overflow for its rounded corners, so shrunk it
 * was cut in half (Raporlar › Markalar, 2026-12-12). Read only.
 */
test("keeps the dashboard's and the reports' cards whole", async ({ page, guard }) => {
  test.setTimeout(PAGES.length * WIDTHS.length * 10_000)
  const found: Record<string, string[]> = {}
  for (const path of PAGES) {
    for (const size of WIDTHS) {
      await test.step(`${path} at ${String(size.width)}`, async () => {
        await page.setViewportSize(size)
        await page.goto(path)
        await expect(pageHeading(page)).toBeVisible()
        await page.waitForLoadState("networkidle")
        const cut = await clipped(page)
        if (cut.length > 0) {
          found[`${path} at ${String(size.width)}`] = cut
        }
      })
    }
  }
  expect(found).toEqual({})
  await guard.assertHealthy()
})
