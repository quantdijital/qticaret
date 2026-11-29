import { describe, expect, it } from "vitest"
import { cartChanges, snapshotOf } from "../cart-changes"
import { cartSnapshotOf, viewCartEvents } from "../cart-payloads"
import { ga4Event, metaEvent } from "../events"
import type { AnalyticsItem } from "../events"
import { checkoutEvents, currencyField, purchaseEvent } from "../payloads"

const mug: AnalyticsItem = { id: "variant_1", name: "Mug", price: 12.99, quantity: 1 }
const line = { variant_id: "variant_1", title: "Mug", quantity: 1, unit_price: 12.99, total: 12.99 }

/** docs/24 D1-5: events are measured in the currency the shopper saw and pays. */
describe("analytics currency", () => {
  it("keeps lira events as they were: no currency field, TRY sent", () => {
    expect(currencyField("try")).toEqual({})
    expect(currencyField(null)).toEqual({})
    const [, params] = ga4Event({ name: "view_item", value: 12.99, items: [mug] })
    expect(params["currency"]).toBe("TRY")
  })

  it("sends a foreign market's currency to GA4 and Meta", () => {
    const event = {
      name: "view_item" as const,
      value: 12.99,
      items: [mug],
      ...currencyField("usd"),
    }
    expect(ga4Event(event)[1]["currency"]).toBe("USD")
    expect(metaEvent(event)?.data["currency"]).toBe("USD")
  })

  it("measures a cart, its checkout and its order in their own currency", () => {
    const cart = { id: "cart_1", item_total: 12.99, currency_code: "eur", items: [line] }
    const [viewed] = viewCartEvents(cart)
    expect(viewed && ga4Event(viewed)[1]["currency"]).toBe("EUR")
    const checkout = checkoutEvents(cart)
    expect(checkout.context.checkout?.currency).toBe("EUR")
    const order = {
      id: "order_1",
      total: 12.99,
      shipping_total: 0,
      currency_code: "eur",
      items: [line],
    }
    expect(ga4Event(purchaseEvent(order))[1]["currency"]).toBe("EUR")
  })

  it("prices an added line in the cart's currency, kept across looks", () => {
    const before = snapshotOf(
      JSON.parse(
        JSON.stringify(
          cartSnapshotOf({ id: "cart_1", item_total: 0, currency_code: "usd", items: [] })
        )
      )
    )
    expect(before?.currency).toBe("USD")
    const after = cartSnapshotOf({
      id: "cart_1",
      item_total: 12.99,
      currency_code: "usd",
      items: [line],
    })
    const [added] = cartChanges(before, after)
    expect(added && ga4Event(added)[1]["currency"]).toBe("USD")
    // A malformed currency kept in the browser is dropped, not sent
    expect(
      snapshotOf({ id: "cart_1", locked: false, items: [], currency: "usd!" })?.currency
    ).toBeUndefined()
  })
})
