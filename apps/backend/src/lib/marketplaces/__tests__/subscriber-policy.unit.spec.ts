import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { marketplaceMarkOf, SUBSCRIBER_POLICY } from "../subscriber-policy"

/**
 * adr/0092 §9: every `order.placed` subscriber is in the policy table (a new
 * one fails here until its author decides), and every one that must not act
 * on a marketplace order checks it first. The messages that answer other
 * events (a parcel, a return) are held in their loaders by the order's mark.
 */

const SUBSCRIBERS = join(__dirname, "../../../subscribers")
const LOADERS = join(__dirname, "../../../workflows/messaging/loaders")

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")

const orderPlacedSubscribers = readdirSync(SUBSCRIBERS)
  .filter((file) => file.endsWith(".ts"))
  .filter((file) => /export const config[\s\S]*["']order\.placed["']/.test(read(SUBSCRIBERS, file)))
  .map((file) => file.replace(/\.ts$/, ""))

describe("order.placed subscriber policy", () => {
  it("finds the subscribers", () => {
    expect(orderPlacedSubscribers.length).toBeGreaterThan(10)
  })

  it.each(orderPlacedSubscribers)("lists %s in the policy table", (name) => {
    expect(Object.keys(SUBSCRIBER_POLICY)).toContain(name)
  })

  const skipping = Object.entries(SUBSCRIBER_POLICY)
    .filter(([name, policy]) => policy === "skip" && orderPlacedSubscribers.includes(name))
    .map(([name]) => name)

  it.each(skipping)("%s returns at once for a marketplace order", (name) => {
    const source = read(SUBSCRIBERS, `${name}.ts`)
    expect(source).toContain(`skipsMarketplaceOrder(container, "${name}"`)
  })

  it("keeps the shop's own work running: alerts, stock, bookkeeping", () => {
    for (const name of [
      "staff-order-alerts",
      "stock-short-alerts",
      "order-exchange-rate",
      "accounting-queue",
    ] as const) {
      expect(SUBSCRIBER_POLICY[name]).toBe("run")
    }
    expect(SUBSCRIBER_POLICY["einvoice-queue"]).toBe("invoice_ours")
    expect(read(join(__dirname, "../../../workflows/einvoice"), "queue-invoices.ts")).toContain(
      'skipsMarketplaceOrder(container, "einvoice-queue"'
    )
  })

  it.each(["order.ts", "parcel.ts", "return-request.ts"])(
    "the %s message loader sends nothing for a marketplace order",
    (file) => {
      expect(read(LOADERS, file)).toContain("marketplaceMarkOf(order.metadata)")
    }
  )
})

/** Subscribers of an order's other events: its cancel, payment, parcel, return (review D1). */
const ORDER_EVENT = /["'](?:order|payment|shipment|delivery)\.[a-z_]+["']|\bRETURN_[A-Z_]+\b/
const orderEventSubscribers = readdirSync(SUBSCRIBERS)
  .filter((file) => file.endsWith(".ts"))
  .filter((file) => {
    const config = /export const config[\s\S]*$/.exec(read(SUBSCRIBERS, file))?.[0] ?? ""
    return ORDER_EVENT.test(config)
  })
  .map((file) => file.replace(/\.ts$/, ""))

describe("order, payment and parcel event subscriber policy", () => {
  it("finds them beyond order.placed", () => {
    expect(orderEventSubscribers).toEqual(
      expect.arrayContaining(["einvoice-cancel", "refund-conversions", "accounting-queue"])
    )
  })

  it.each(orderEventSubscribers)("lists %s in the policy table", (name) => {
    expect(Object.keys(SUBSCRIBER_POLICY)).toContain(name)
  })

  it("lets no refund of a marketplace order reach the conversion APIs", () => {
    expect(read(SUBSCRIBERS, "refund-conversions.ts")).toContain(
      'skipsMarketplaceOrder(container, "refund-conversions"'
    )
  })
})

describe("marketplaceMarkOf", () => {
  it("reads the import's mark, nothing else", () => {
    const mark = { channel: "trendyol", market: "default", remote_order_number: "1" }
    expect(marketplaceMarkOf({ marketplace: mark })).toEqual(mark)
    expect(marketplaceMarkOf({ marketplace: { channel: "ebay" } })).toBeNull()
    expect(marketplaceMarkOf({ marketplace: "trendyol" })).toBeNull()
    expect(marketplaceMarkOf(null)).toBeNull()
  })
})
