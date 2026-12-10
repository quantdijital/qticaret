import {
  GetLegacyOrder,
  GetLegacyOrders,
} from "../../../api/store/customers/me/legacy-orders/validators"
import { legacyOrderFilters } from "../legacy-order-reads"

/** adr/0042 §4: the old-order reads fail closed on the customer, for both audiences (M3). */
describe("legacy order filters", () => {
  it.each([undefined, null, "", "cus_", "lord_01ABC", "cus_01ABC' OR 1=1", "CUS_01ABC"])(
    "answers the one 404 for a customer id %p, never an unfiltered query",
    (customerId) => {
      for (const withErased of [false, true]) {
        expect(() =>
          legacyOrderFilters({ customer_id: customerId, with_erased: withErased })
        ).toThrow("legacy_orders.unknown")
      }
    }
  )

  it("filters by the customer, and the store's by unerased rows too", () => {
    expect(legacyOrderFilters({ customer_id: "cus_01ABC", with_erased: false })).toEqual({
      customer_id: "cus_01ABC",
      erased_at: null,
    })
    expect(legacyOrderFilters({ customer_id: "cus_01ABC", with_erased: true })).toEqual({
      customer_id: "cus_01ABC",
    })
  })
})

describe("legacy order queries", () => {
  it("takes the storefront's language and the page, nothing else", () => {
    expect(GetLegacyOrders.parse({ locale: "en" })).toEqual({ limit: 20, offset: 0, locale: "en" })
    expect(GetLegacyOrder.parse({ locale: "en" })).toEqual({ locale: "en" })
    expect(GetLegacyOrders.safeParse({ limit: "51" }).success).toBe(false)
    expect(GetLegacyOrders.safeParse({ email: "a@example.com" }).success).toBe(false)
    expect(GetLegacyOrder.safeParse({ fields: "*email" }).success).toBe(false)
  })
})
