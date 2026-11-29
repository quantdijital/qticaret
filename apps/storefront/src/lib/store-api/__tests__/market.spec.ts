import { describe, expect, it } from "vitest"
import type { StoreVariant } from "@qticaret/types"
import { currencyOf } from "@qticaret/ui"
import { isLiraForTurkey, regionMoveOf } from "../../cart/market-region"
import { withCountWord, withCurrency, wordsIn } from "../../i18n"
import { joinNotices, marketNoticeOf } from "../../views/market-notice"
import { variantPrice } from "../../views/price"
import { liraMarket, marketFor } from "../market-pick"
import type { StoreMarket } from "../market-pick"

const LIRA = liraMarket("reg_try")
const OPEN: StoreMarket[] = [
  { locale: "tr", region_id: "reg_try", currency_code: "try", international: false },
  { locale: "en", region_id: "reg_intl", currency_code: "usd", international: true },
]

/** docs/24 D1-5, K12: the URL's language picks the region and currency, nothing else. */
describe("the URL's market", () => {
  it("prices /en in the international region while the backend names it", () => {
    expect(marketFor(OPEN, "en", LIRA)).toEqual({
      regionId: "reg_intl",
      currency: "usd",
      international: true,
    })
  })

  it("stays in lira when the backend names none, or a malformed one", () => {
    expect(marketFor([], "en", LIRA)).toBe(LIRA)
    expect(
      marketFor(
        [{ locale: "en", region_id: "reg_x", currency_code: "dollars", international: true }],
        "en",
        LIRA
      )
    ).toBe(LIRA)
    expect(
      marketFor(
        [{ locale: "en", region_id: "", currency_code: "usd", international: true }],
        "en",
        LIRA
      )
    ).toBe(LIRA)
  })

  it("moves a cart only when it says its region and it is another", () => {
    expect(regionMoveOf("reg_try", "reg_intl")).toBe("reg_intl")
    expect(regionMoveOf("reg_intl", "reg_intl")).toBeNull()
    expect(regionMoveOf(undefined, "reg_intl")).toBeNull()
  })
})

const variant = { id: "variant_1", calculated_price: { calculated_amount: 12.99 } } as StoreVariant

describe("prices in the market's currency", () => {
  it("draws a Turkish page exactly as before", () => {
    const t = wordsIn("tr")
    expect(withCurrency(t, "try")).toBe(t)
    expect(withCurrency(t, null)).toBe(t)
    expect(currencyOf(t)).toBe("TRY")
    expect(variantPrice(variant, {}, t)?.current).toBe("12,99 TL")
  })

  it("shows /en prices in dollars when its market is abroad", () => {
    const t = withCurrency(wordsIn("en"), "usd")
    expect(currencyOf(t)).toBe("USD")
    expect(t.locale).toBe("en")
    expect(t("checkout.free")).toBe("Free")
    expect(variantPrice(variant, {}, t)?.current).toBe("$12.99")
    // The shop's count word keeps the currency
    expect(currencyOf(withCountWord("tur", t))).toBe("USD")
  })

  it("prices a lira cart under /en in lira", () => {
    const t = withCurrency(withCurrency(wordsIn("en"), "usd"), "try")
    expect(currencyOf(t)).toBe("TRY")
    expect(variantPrice(variant, {}, t)?.current).toBe("₺12.99")
  })
})

describe("the checkout's currency notice", () => {
  const en = wordsIn("en")
  const abroad = { international: true }

  it("says a cart went to lira for a Turkish address on a page abroad", () => {
    expect(isLiraForTurkey(abroad, "try")).toBe(true)
    expect(marketNoticeOf(abroad, "try", en)).toBe(en("checkout.region_lira_notice"))
    expect(marketNoticeOf(abroad, "try", wordsIn("tr"))).toContain("Türk lirasına")
  })

  it("names the buyer's customs on a foreign currency cart", () => {
    expect(marketNoticeOf(abroad, "usd", en)).toBe(en("checkout.duties_notice"))
    expect(en("checkout.duties_notice")).toContain("DAP")
  })

  it("says nothing on a Turkish page's lira cart", () => {
    expect(marketNoticeOf({ international: false }, "try", wordsIn("tr"))).toBeNull()
    expect(joinNotices(null, undefined)).toBeNull()
    expect(joinNotices("A.", "B.")).toBe("A. B.")
  })
})
