import { beforeEach, describe, expect, it, vi } from "vitest"

const store = vi.hoisted(() => ({ storePost: vi.fn() }))
vi.mock("../../store-api/server", () => store)
const market = vi.hoisted(() => ({
  liraRegion: vi.fn(),
  requestMarket: vi.fn(),
}))
vi.mock("../../store-api/market", () => market)

const { alignCartMarket, cartToLira } = await import("../market-cart")

const LIRA = { id: "reg_try", currency_code: "try" }
const ABROAD = "reg_intl"
const LINK = { qt_payment_link: "plink_1" }

/** docs/24 D1-5: carts follow the market; a payment link's cart never moves (adr/0051). */
describe("market cart moves", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.storePost.mockResolvedValue({})
    market.liraRegion.mockResolvedValue(LIRA)
    market.requestMarket.mockResolvedValue({ regionId: ABROAD })
  })

  it("moves a foreign cart to lira for a Turkish address", async () => {
    expect(await cartToLira({ id: "cart_1", region_id: ABROAD, currency_code: "usd" })).toBe(true)
    expect(store.storePost).toHaveBeenCalledWith("/store/carts/cart_1", { region_id: LIRA.id })
  })

  it("leaves a lira cart where it is", async () => {
    expect(await cartToLira({ id: "cart_1", region_id: LIRA.id, currency_code: "try" })).toBe(false)
    expect(store.storePost).not.toHaveBeenCalled()
  })

  it("never moves a payment link's cart (security review of PR #542, I1)", async () => {
    expect(
      await cartToLira({ id: "cart_1", region_id: ABROAD, currency_code: "usd", metadata: LINK })
    ).toBe(false)
    await alignCartMarket({ id: "cart_1", region_id: LIRA.id, metadata: LINK })
    expect(store.storePost).not.toHaveBeenCalled()
    expect(market.liraRegion).not.toHaveBeenCalled()
  })

  it("moves an ordinary cart to the URL's market", async () => {
    await alignCartMarket({ id: "cart_1", region_id: LIRA.id })
    expect(store.storePost).toHaveBeenCalledWith("/store/carts/cart_1", { region_id: ABROAD })
  })
})
