import type { MedusaContainer } from "@medusajs/framework/types"
import { forgetStoreMarkets, storeMarkets } from "../markets"

/** A shop with its lira region only: no international region, so no settings are read. */
function shop() {
  const graph = jest.fn(() =>
    Promise.resolve({ data: [{ id: "reg_try", currency_code: "try", metadata: null }] })
  )
  const container = { resolve: () => ({ graph }) } as unknown as MedusaContainer
  return { container, graph }
}

/** `/store/markets` is asked without signing in: kept a minute (security review of PR #542, L1). */
describe("storeMarkets cache", () => {
  beforeEach(() => {
    forgetStoreMarkets()
  })

  it("reads the regions once for many asks", async () => {
    const { container, graph } = shop()
    const first = await storeMarkets(container)
    const again = await Promise.all([storeMarkets(container), storeMarkets(container)])

    expect(again).toEqual([first, first])
    expect(first.length).toBeGreaterThan(0)
    expect(graph).toHaveBeenCalledTimes(1)
  })

  it("reads afresh once forgotten (a settings save, a plan, a rate run)", async () => {
    const { container, graph } = shop()
    await storeMarkets(container)
    forgetStoreMarkets()
    await storeMarkets(container)

    expect(graph).toHaveBeenCalledTimes(2)
  })
})
