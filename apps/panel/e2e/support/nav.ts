import type { Locator, Page } from "@playwright/test"

/** Under this width the panel is the phone app: a tab bar at the bottom, the menu in "Daha fazla". */
const PHONE_MAX = 767

/** The page's header in the DOM: on a phone, the bar at the top; wider, the page's own header. */
export const HEADER_SELECTOR = "[data-slot=mobile-top-bar], #content header"

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) <= PHONE_MAX

/**
 * Where a page's header actions sit: on a phone the bar at the top (spec
 * §4: at most two, the rest behind "…"), wider the header over the page.
 */
export function pageActions(page: Page): Locator {
  return isPhone(page)
    ? page.locator("[data-slot=mobile-top-bar]")
    : page.locator("#content header").first()
}

/**
 * Opens a menu item by its label on any screen: on a phone the tab of that
 * name, else "Daha fazla" and its row; wider, the sidebar's link (opening
 * its group when the item is a page under another).
 */
export async function openNav(page: Page, label: string): Promise<void> {
  if (isPhone(page)) {
    const tabs = page.getByRole("navigation", { name: "Sekmeler" })
    const tab = tabs.getByRole("link", { name: label, exact: true })
    if ((await tab.count()) > 0) {
      await tab.click()
      return
    }
    await tabs.getByRole("link", { name: "Daha fazla" }).click()
    await page.getByRole("main").getByRole("link", { name: label, exact: true }).first().click()
    return
  }
  const menu = page.getByRole("navigation", { name: "Ana menü" })
  const link = menu.getByRole("link", { name: label, exact: true }).first()
  if (!(await link.isVisible())) {
    // A page under a closed group: its parent opens it
    await menu.getByRole("button", { name: label }).first().click()
  }
  await link.click()
}

/** A list's rows on any screen: a table's rows, or a phone's list rows (DataTable `mobileRow`). */
export const LIST_ROWS = "main table tbody tr, main [data-slot=mobile-row]"

/** The links that open a list's records, on any screen. */
export const RECORD_LINKS = "main table tbody tr a, main [data-slot=mobile-row] a"
