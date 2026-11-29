import { beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({ storePost: vi.fn(), storeCall: vi.fn(), storeGet: vi.fn() }))
vi.mock("@/lib/store-api/server", () => api)

const { PlaceOrder, acceptTerms } = await import("../place-order")

const NOT_AGED = { age_check: { required: false, min_age: null, declared: false } }
const ASKED = { residency: { asked: true, declaration: null, lira_required: false } }

const inputOf = (fields: Record<string, string>) => ({
  ...PlaceOrder.parse({ provider_id: "pp_paytr_paytr", ...fields }),
  contracts: [],
})

const answer = (path: string) => Promise.resolve(path.endsWith("/residency") ? ASKED : NOT_AGED)

/** docs/24 D1-6: the citizenship and residence of a foreign-currency service cart. */
describe("acceptTerms and the residency declaration", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.storeGet.mockImplementation(answer)
  })

  it("asks nothing of a lira cart, nor calls the backend for it", async () => {
    expect(await acceptTerms("cart_1", inputOf({}), "try")).toBeNull()
    expect(api.storeGet).not.toHaveBeenCalledWith("/store/carts/cart_1/residency")
    expect(api.storePost).not.toHaveBeenCalled()
  })

  it("wants both answers before sending them", async () => {
    expect(await acceptTerms("cart_1", inputOf({ turkish_citizen: "yes" }), "usd")).toBe(
      "checkout.residency_required"
    )
    expect(api.storePost).not.toHaveBeenCalled()
  })

  it("sends the answers as booleans, and lets one living abroad on", async () => {
    api.storePost.mockResolvedValue({
      residency: {
        asked: true,
        declaration: { turkish_citizen: true, resident_in_turkey: false },
        lira_required: false,
      },
    })
    const input = inputOf({ turkish_citizen: "yes", resident_in_turkey: "no" })
    expect(await acceptTerms("cart_1", input, "usd")).toBeNull()
    expect(api.storePost).toHaveBeenCalledWith("/store/carts/cart_1/residency", {
      turkish_citizen: true,
      resident_in_turkey: false,
    })
  })

  it("tells a resident Turkish citizen to pay in lira", async () => {
    api.storePost.mockResolvedValue({
      residency: {
        asked: true,
        declaration: { turkish_citizen: true, resident_in_turkey: true },
        lira_required: true,
      },
    })
    const input = inputOf({ turkish_citizen: "yes", resident_in_turkey: "yes" })
    expect(await acceptTerms("cart_1", input, "usd")).toBe("international.resident_in_lira")
  })

  it("takes only yes or no", () => {
    expect(PlaceOrder.safeParse({ provider_id: "credit", turkish_citizen: "true" }).success).toBe(
      false
    )
  })
})
