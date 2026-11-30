import { describe, expect, it } from "vitest"
import { atolyeTheme } from "@qticaret/theme-atolye"
import type { ActionResult, CartPageView, ThemeActions } from "@qticaret/ui"
import { wordsIn } from "@/lib/i18n"
import { renderPage } from "@/test/theme-render"

const done = (): Promise<ActionResult> => Promise.resolve({ ok: true, error: null })
const nothing = (): Promise<void> => Promise.resolve()

const actions = {
  addToCart: done,
  changeCartLine: nothing,
  applyPromotion: done,
  removePromotion: nothing,
} as unknown as ThemeActions

const view = (over: Partial<CartPageView> = {}): CartPageView => ({
  lines: [
    {
      id: "cali_1",
      title: "Knife",
      detail: null,
      quantity: 1,
      total: "$40,000.00",
      original: null,
      image: null,
      addons: [],
      nonWithdrawable: false,
    },
  ],
  items: "$40,000.00",
  discount: null,
  subtotal: "$40,000.00",
  promotions: [],
  freeShipping: null,
  error: null,
  ...over,
})

/**
 * The cart's note (docs/24 D2-5, a foreign cart past the ETGB limits): new
 * optional data only (adr/0066). Without it the page is drawn as before.
 */
describe("the cart page's note", () => {
  const en = wordsIn("en")
  const notice = en("checkout.export_limit_notice")

  it("is drawn once, as the cart's other notes are, when given", () => {
    const html = renderPage(atolyeTheme, "CartPage", { view: view({ notice }), actions })
    expect(html.split(notice)).toHaveLength(2)
    expect(html).toContain('role="note"')
  })

  it("leaves the page as it was when absent or null", () => {
    const plain = renderPage(atolyeTheme, "CartPage", { view: view(), actions })
    expect(plain).not.toContain(notice)
    expect(renderPage(atolyeTheme, "CartPage", { view: view({ notice: null }), actions })).toBe(
      plain
    )
  })
})
