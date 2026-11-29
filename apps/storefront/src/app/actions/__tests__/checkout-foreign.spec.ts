import { beforeEach, describe, expect, it, vi } from "vitest"
import { StoreApiError } from "@/lib/store-api/errors"

const next = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`)
  }),
}))
vi.mock("next/cache", () => ({ revalidatePath: next.revalidatePath }))
vi.mock("next/navigation", () => ({ redirect: next.redirect }))
vi.mock("@/lib/i18n/request", () => ({ requestLocale: () => Promise.resolve("en") }))
vi.mock("@/lib/account/session", () => ({ sessionToken: () => Promise.resolve(null) }))
vi.mock("@/lib/account/auth", () => ({ rememberAddress: () => Promise.resolve() }))
const cart = vi.hoisted(() => ({ region_id: "reg_try" }))
vi.mock("@/lib/checkout/cart", () => ({
  checkoutCart: () => Promise.resolve({ id: "cart_1", items: [], ...cart }),
}))
vi.mock("@/lib/store-api/market", () => ({
  requestMarket: () => Promise.resolve({ regionId: "reg_eur" }),
  regionCountries: () => Promise.resolve(["de"]),
}))
vi.mock("@/lib/views/checkout-foreign", () => ({ asksForeignAddress: () => true }))
vi.mock("@/lib/cart/market-region", () => ({
  regionMoveOf: (from: string, to: string) => (from === to ? null : to),
}))
const store = vi.hoisted(() => ({ storePost: vi.fn() }))
vi.mock("@/lib/store-api/server", () => ({ storePost: store.storePost }))

const { saveForeignAddress } = await import("../checkout-foreign")

const submit = () => {
  const form = new FormData()
  for (const [key, value] of Object.entries({
    email: "anna@example.com",
    phone: "+49 30 1234567",
    first_name: "Anna",
    last_name: "Schmidt",
    country: "de",
    address_1: "Invalidenstraße 1",
    address_2: "",
    city: "Berlin",
    province: "",
    postal_code: "10115",
  })) {
    form.set(key, value)
  }
  return saveForeignAddress({ ok: false, error: null }, form)
}

/** docs/24 §3 D1: the region move and the address are two updates. */
describe("saving a foreign address", () => {
  beforeEach(() => {
    store.storePost.mockReset()
    cart.region_id = "reg_try"
  })

  it("asks the shopper to save again when the cart moved but the address failed", async () => {
    store.storePost
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new StoreApiError(400, "cart.address_required", null))

    await expect(submit()).resolves.toEqual({
      ok: false,
      error: "checkout.address_save_again",
    })
    expect(store.storePost).toHaveBeenCalledTimes(2)
    expect(store.storePost.mock.calls[0]?.[1]).toMatchObject({ region_id: "reg_eur" })
  })

  it("answers the move's own refusal as before", async () => {
    store.storePost.mockRejectedValueOnce(new StoreApiError(400, "cart.address_required", null))

    await expect(submit()).resolves.toEqual({
      ok: false,
      error: "cart.address_required",
    })
    expect(store.storePost).toHaveBeenCalledTimes(1)
  })

  it("answers the address's refusal as before when the cart did not move", async () => {
    cart.region_id = "reg_eur"
    store.storePost.mockRejectedValueOnce(new StoreApiError(400, "cart.address_required", null))

    await expect(submit()).resolves.toEqual({ ok: false, error: "cart.address_required" })
    expect(store.storePost).toHaveBeenCalledTimes(1)
  })
})
