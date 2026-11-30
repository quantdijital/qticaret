import ExchangeRatesModuleService from "../service"

// eslint-disable-next-line @typescript-eslint/unbound-method -- called with a stand-in `this`
const storeSheet = ExchangeRatesModuleService.prototype.storeSheet

const SHEET = {
  source: "tcmb",
  rate_date: "2026-11-30",
  rates: {
    usd: { forex_buying: "40", forex_selling: "40.1" },
    eur: { forex_buying: "45", forex_selling: "45.1" },
  },
}

const rejected = (currency: string) => ({
  id: `exr_${currency}`,
  currency_code: currency,
  rejected_at: new Date("2026-11-30T13:00:00Z"),
})

function serviceWith(stored: Record<string, ReturnType<typeof rejected> | undefined>) {
  return {
    listExchangeRates: jest.fn(({ currency_code: currency }: { currency_code: string }) =>
      Promise.resolve(stored[currency] ? [stored[currency]] : [])
    ),
    updateExchangeRates: jest.fn((row: { id: string }) =>
      Promise.resolve({ ...row, rejected_at: null })
    ),
    createExchangeRates: jest.fn((row: { currency_code: string }) =>
      Promise.resolve({ id: `exr_new_${row.currency_code}`, ...row })
    ),
  }
}

/** Security review of #567: the euro kept for the ETGB limit never revives a rejected rate. */
describe("storeSheet with a side currency", () => {
  it("leaves the side currency's rejected row rejected, reviving only the priced one", async () => {
    const service = serviceWith({ usd: rejected("usd"), eur: rejected("eur") })
    const { created, rows } = await storeSheet.call(service as never, SHEET, ["usd"], new Date(), [
      "eur",
    ])
    expect(service.updateExchangeRates).toHaveBeenCalledTimes(1)
    expect(service.updateExchangeRates).toHaveBeenCalledWith({ id: "exr_usd", rejected_at: null })
    expect(service.createExchangeRates).not.toHaveBeenCalled()
    expect(created).toEqual([])
    expect(rows.map((row) => row.id)).toEqual(["exr_usd"])
  })

  it("stores a new side currency's rate, created for the compensation to take back", async () => {
    const service = serviceWith({})
    const { created } = await storeSheet.call(service as never, SHEET, ["usd"], new Date(), ["eur"])
    expect(created).toEqual(["exr_new_usd", "exr_new_eur"])
  })

  it("treats a priced currency named as a side one too as priced", async () => {
    const service = serviceWith({ eur: rejected("eur") })
    await storeSheet.call(service as never, SHEET, ["eur"], new Date(), ["eur"])
    expect(service.updateExchangeRates).toHaveBeenCalledWith({ id: "exr_eur", rejected_at: null })
    expect(service.listExchangeRates).toHaveBeenCalledTimes(1)
  })
})
