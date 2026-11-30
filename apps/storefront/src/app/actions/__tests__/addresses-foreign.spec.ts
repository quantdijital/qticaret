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
const auth = vi.hoisted(() => ({
  currentCustomer: vi.fn(),
  rememberAddress: vi.fn(),
}))
vi.mock("@/lib/account/auth", () => auth)
const market = vi.hoisted(() => ({ international: true }))
vi.mock("@/lib/store-api/market", () => ({
  requestMarket: () => Promise.resolve({ regionId: "reg_usd", ...market }),
  regionCountries: () => Promise.resolve(["de", "tr"]),
}))
const store = vi.hoisted(() => ({ storePost: vi.fn() }))
vi.mock("@/lib/store-api/server", () => ({ storePost: store.storePost }))

const { saveForeignBookAddress } = await import("../addresses-foreign")

const submit = (over: Record<string, string> = {}) => {
  const form = new FormData()
  for (const [key, value] of Object.entries({
    phone: "+49 30 1234567",
    first_name: "Anna",
    last_name: "Schmidt",
    country: "de",
    address_1: "Invalidenstraße 1",
    address_2: "",
    city: "Berlin",
    province: "",
    postal_code: "10115",
    ...over,
  })) {
    form.set(key, value)
  }
  return saveForeignBookAddress({ ok: false, error: null }, form)
}

/** docs/24 §3 D1: the account's book abroad takes a foreign address, never a Turkish one. */
describe("saving a foreign address in the book", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    market.international = true
    auth.currentCustomer.mockResolvedValue({ id: "cus_1", email: "anna@example.com" })
    auth.rememberAddress.mockResolvedValue(undefined)
    store.storePost.mockResolvedValue({})
  })

  it("adds a foreign address and goes back to the English book", async () => {
    await expect(submit()).rejects.toThrow("redirect:/en/account/addresses")
    expect(auth.rememberAddress).toHaveBeenCalledWith(
      expect.objectContaining({ country_code: "de", phone: "+49301234567", address_2: null })
    )
    expect(store.storePost).not.toHaveBeenCalled()
  })

  it("changes a saved address by its id", async () => {
    await expect(submit({ id: "cuaddr_01ABCDEFGHJK" })).rejects.toThrow("redirect:")
    expect(store.storePost).toHaveBeenCalledWith(
      "/store/customers/me/addresses/cuaddr_01ABCDEFGHJK",
      expect.objectContaining({ city: "Berlin", country_code: "de" })
    )
  })

  it("refuses Turkey even when the region lists it, and control characters", async () => {
    await expect(submit({ country: "tr" })).resolves.toEqual({
      ok: false,
      error: "checkout.country_required",
    })
    await expect(submit({ address_1: "Invalidenstraße‮ 1" })).resolves.toMatchObject({
      ok: false,
    })
    await expect(submit({ city: "Ber\u0000lin" })).resolves.toMatchObject({ ok: false })
    expect(auth.rememberAddress).not.toHaveBeenCalled()
  })

  it("takes nothing while the shop does not sell abroad", async () => {
    market.international = false
    await expect(submit()).resolves.toEqual({ ok: false, error: "checkout.address_invalid" })
    expect(auth.rememberAddress).not.toHaveBeenCalled()
  })

  it("answers the backend's refusal with the form's message", async () => {
    store.storePost.mockRejectedValue(new StoreApiError(404, "not_found", null))
    await expect(submit({ id: "cuaddr_01ABCDEFGHJK" })).resolves.toEqual({
      ok: false,
      error: "checkout.address_invalid",
    })
  })

  it("sends a signed-out shopper to sign in", async () => {
    auth.currentCustomer.mockResolvedValue(null)
    await expect(submit()).rejects.toThrow("redirect:/en/account/login")
  })
})
