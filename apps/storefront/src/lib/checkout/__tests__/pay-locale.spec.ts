import { beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({ storePost: vi.fn(), storeCall: vi.fn(), storeGet: vi.fn() }))
const i18n = vi.hoisted(() => ({ requestLocale: vi.fn() }))
vi.mock("@/lib/store-api/server", () => api)
vi.mock("@/lib/i18n/request", () => i18n)
vi.mock("../../env", () => ({
  storefrontEnv: () => ({ STOREFRONT_ORIGIN: "https://shop.example" }),
}))

const { completeCart, startPayment } = await import("../pay")

/** docs/24 E2: an English checkout tells the backend its language; a Turkish one as before. */
describe("checkout language", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.storeCall.mockResolvedValue({ payment_session: { id: "ps_1" }, type: "cart" })
  })

  it("starts an English payment with ?locale=en", async () => {
    i18n.requestLocale.mockResolvedValue("en")
    await startPayment("cart_1", "pp_cod_cod")
    expect(api.storeCall).toHaveBeenCalledWith(
      "/store/carts/cart_1/payment-session",
      expect.objectContaining({ method: "POST", query: { locale: "en" } })
    )
  })

  it("starts a Turkish payment with no language", async () => {
    i18n.requestLocale.mockResolvedValue("tr")
    await startPayment("cart_1", "pp_cod_cod")
    const [, options] = api.storeCall.mock.calls[0] as [string, Record<string, unknown>]
    expect(options).not.toHaveProperty("query")
  })

  it("completes an English cart with ?locale=en, a Turkish one without", async () => {
    i18n.requestLocale.mockResolvedValueOnce("en").mockResolvedValueOnce("tr")
    await completeCart("cart_1")
    await completeCart("cart_2")
    expect(api.storeCall).toHaveBeenNthCalledWith(1, "/store/carts/cart_1/complete", {
      method: "POST",
      query: { locale: "en" },
      body: {},
    })
    expect(api.storeCall).toHaveBeenNthCalledWith(2, "/store/carts/cart_2/complete", {
      method: "POST",
      body: {},
    })
  })
})
