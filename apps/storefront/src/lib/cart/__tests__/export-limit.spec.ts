import { beforeEach, describe, expect, it, vi } from "vitest"
import { wordsIn } from "../../i18n"
import { StoreApiError } from "../../store-api/errors"
import { exportLimitNoticeOf, joinNotices, marketNoticeOf } from "../../views/market-notice"
import { cartPastExportLimit } from "../export-limit"

const store = vi.hoisted(() => ({ storeGet: vi.fn() }))
vi.mock("../../store-api/server", () => ({ storeGet: store.storeGet }))

/** docs/24 D2-5: the ETGB limit warning on the cart and checkout. */
describe("the ETGB limit warning", () => {
  beforeEach(() => {
    store.storeGet.mockReset()
  })

  it("asks the backend about a foreign-currency cart, never about a lira one", async () => {
    store.storeGet.mockResolvedValue({ export_limit: { exceeded: true } })
    await expect(cartPastExportLimit({ id: "cart_1", currency_code: "usd" })).resolves.toBe(true)
    expect(store.storeGet).toHaveBeenCalledWith("/store/carts/cart_1/export-limit")

    store.storeGet.mockClear()
    await expect(cartPastExportLimit({ id: "cart_1", currency_code: "try" })).resolves.toBe(false)
    await expect(cartPastExportLimit(null)).resolves.toBe(false)
    expect(store.storeGet).not.toHaveBeenCalled()
  })

  it("reads a cart within the limits, an odd answer or a refusal as no warning", async () => {
    store.storeGet.mockResolvedValueOnce({ export_limit: { exceeded: false } })
    await expect(cartPastExportLimit({ id: "c", currency_code: "EUR" })).resolves.toBe(false)
    store.storeGet.mockResolvedValueOnce({})
    await expect(cartPastExportLimit({ id: "c", currency_code: "eur" })).resolves.toBe(false)
    store.storeGet.mockRejectedValueOnce(new StoreApiError(404, "cart.unknown", null))
    await expect(cartPastExportLimit({ id: "c", currency_code: "eur" })).resolves.toBe(false)
    store.storeGet.mockRejectedValueOnce(new Error("network"))
    await expect(cartPastExportLimit({ id: "c", currency_code: "eur" })).rejects.toThrow("network")
  })

  it("words the warning in the page's language, beside the customs note", () => {
    const en = wordsIn("en")
    const tr = wordsIn("tr")
    expect(exportLimitNoticeOf(true, "usd", en)).toBe(en("checkout.export_limit_notice"))
    expect(en("checkout.export_limit_notice")).toMatch(/30,000 €.*600 kg/)
    expect(tr("checkout.export_limit_notice")).toMatch(/30\.000 €.*600 kg/)
    expect(exportLimitNoticeOf(false, "usd", en)).toBeNull()
    expect(exportLimitNoticeOf(true, "try", tr)).toBeNull()
    expect(
      joinNotices(
        marketNoticeOf({ international: true }, "usd", en),
        exportLimitNoticeOf(true, "usd", en)
      )
    ).toBe(`${en("checkout.duties_notice")} ${en("checkout.export_limit_notice")}`)
  })
})
