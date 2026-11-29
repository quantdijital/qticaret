import { Modules } from "@medusajs/framework/utils"
import { planModeFor } from "../../lib/plan-guard"
import { GOOGLE_MERCHANT_MODULE } from "../../modules/google-merchant"
import { syncMerchantProductsWorkflow } from "../../workflows/google/merchant"
import {
  internationalSalesOn,
  internationalSalesOpen,
  internationalSettings,
} from "../../workflows/international/gate"
import { refreshExchangePricesWorkflow } from "../../workflows/international/exchange-prices"
import { runExchangeRates } from "../exchange-rates"

jest.mock("../../workflows/international/gate", () => ({
  internationalSalesOn: jest.fn(),
  internationalSalesOpen: jest.fn(),
  internationalSettings: jest.fn(),
}))
jest.mock("../../workflows/international/exchange-prices", () => ({
  refreshExchangePricesWorkflow: jest.fn(),
}))
jest.mock("../../workflows/google/merchant", () => ({
  syncMerchantProductsWorkflow: jest.fn(),
}))
jest.mock("../../lib/plan-guard", () => ({ planModeFor: jest.fn() }))

const now = new Date("2026-11-27T13:00:00Z")
const refreshRun = jest.fn()
const syncRun = jest.fn()
const sentOffers = jest.fn()
const createNotifications = jest.fn()

const container = {
  resolve: (key: string) =>
    key === GOOGLE_MERCHANT_MODULE
      ? { sentOffers }
      : key === Modules.NOTIFICATION
        ? { createNotifications }
        : undefined,
}

const run = () => runExchangeRates(container as never, now)

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(internationalSalesOn).mockResolvedValue(true)
  jest.mocked(internationalSettings).mockResolvedValue({ currency: "usd" } as never)
  jest.mocked(internationalSalesOpen).mockResolvedValue(false)
  jest.mocked(planModeFor).mockResolvedValue("open")
  jest.mocked(refreshExchangePricesWorkflow).mockReturnValue({ run: refreshRun } as never)
  jest.mocked(syncMerchantProductsWorkflow).mockReturnValue({ run: syncRun } as never)
  refreshRun.mockRejectedValue(new Error("tcmb down"))
  syncRun.mockResolvedValue({ result: {} })
  createNotifications.mockResolvedValue([])
  sentOffers.mockResolvedValue(
    new Map([
      ["en~variant_1", "h1"],
      ["variant_1", "h2"],
    ])
  )
})

describe("exchange rate job: stale rates close the foreign Merchant sources", () => {
  it("syncs Merchant at once when a failed run leaves the market not open", async () => {
    expect(await run()).toEqual({ ran: true, ok: false })
    expect(internationalSalesOpen).toHaveBeenCalledWith(container, "usd", now)
    expect(syncRun).toHaveBeenCalledWith({ input: { trigger: "exchange_rates" } })
  })

  it("leaves Merchant to its schedule while the last rate is still fresh", async () => {
    jest.mocked(internationalSalesOpen).mockResolvedValue(true)
    await run()
    expect(syncRun).not.toHaveBeenCalled()
  })

  it("does not sync when no foreign offer was sent", async () => {
    sentOffers.mockResolvedValue(new Map([["variant_1", "h2"]]))
    await run()
    expect(syncRun).not.toHaveBeenCalled()
  })

  it("does not sync while the shop is suspended", async () => {
    jest.mocked(planModeFor).mockResolvedValue("suspended")
    await run()
    expect(syncRun).not.toHaveBeenCalled()
  })

  it("does not sync after a successful run", async () => {
    refreshRun.mockResolvedValue({ result: { written: { variants: 3 } } })
    expect(await run()).toEqual({ ran: true, ok: true, variants: 3 })
    expect(syncRun).not.toHaveBeenCalled()
  })

  it("keeps the job's result when the Merchant sync throws", async () => {
    syncRun.mockRejectedValue(new Error("google down"))
    expect(await run()).toEqual({ ran: true, ok: false })
  })
})
