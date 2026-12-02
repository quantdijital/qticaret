import { SUBSCRIBER_POLICY } from "../../../lib/marketplaces/subscriber-policy"
import type { PolicySubscriber } from "../../../lib/marketplaces/subscriber-policy"
import placed from "../../../subscribers/order-placed-message"
import conversions from "../../../subscribers/conversions"
import { isMarketplaceOrder, skipsMarketplaceOrder } from "../orders-channel"

const sendMessage = jest.fn()
jest.mock("../../messaging/send-message", () => ({
  sendMessageWorkflow: () => ({ run: sendMessage }),
}))
const sendConversions = jest.fn()
jest.mock("../../conversions/send", () => ({
  sendPurchaseConversionsWorkflow: () => ({ run: sendConversions }),
}))

interface Shape {
  metadata?: Record<string, unknown> | null
  sales_channel_id?: string | null
  invoice_by?: string
  currency_code?: string
  country_code?: string
  /** A package carries a number the shop typed (no invoice of ours). */
  typed?: boolean
  channelOf?: string[]
}

/** A container whose order and marketplace channels are `shape`. */
function containerOf(shape: Shape) {
  const graph = jest.fn(() =>
    Promise.resolve({
      data: [
        {
          id: "order_1",
          metadata: shape.metadata ?? null,
          sales_channel_id: shape.sales_channel_id ?? null,
          currency_code: shape.currency_code ?? "try",
          shipping_address: { country_code: shape.country_code ?? "tr" },
        },
      ],
    })
  )
  const listMarketplaceChannels = jest.fn((filters: Record<string, unknown>) =>
    Promise.resolve(
      filters["sales_channel_id"] &&
        (shape.channelOf ?? []).includes(filters["sales_channel_id"] as string)
        ? [{ id: "mpch_1" }]
        : filters["channel"]
          ? [{ listing_settings: shape.invoice_by ? { invoice_by: shape.invoice_by } : null }]
          : []
    )
  )
  const listMarketplaceOrders = jest.fn(() => Promise.resolve([{ id: "mpo_1" }]))
  const listMarketplacePackages = jest.fn(() =>
    Promise.resolve(shape.typed ? [{ id: "mpkg_1" }] : [])
  )
  const marketplace = { listMarketplaceChannels, listMarketplaceOrders, listMarketplacePackages }
  return {
    resolve: (key: string) => (key === "query" ? { graph } : marketplace),
  } as never
}

const MARK = { marketplace: { channel: "trendyol", market: "default", remote_order_number: "9" } }

describe("isMarketplaceOrder", () => {
  it("reads the import's mark, or a marketplace channel's sales channel", async () => {
    expect(await isMarketplaceOrder(containerOf({ metadata: MARK }), "order_1")).toBe(true)
    expect(
      await isMarketplaceOrder(
        containerOf({ sales_channel_id: "sc_ty", channelOf: ["sc_ty"] }),
        "order_1"
      )
    ).toBe(true)
    expect(await isMarketplaceOrder(containerOf({ sales_channel_id: "sc_web" }), "order_1")).toBe(
      false
    )
  })
})

describe("skipsMarketplaceOrder", () => {
  const names = Object.keys(SUBSCRIBER_POLICY) as PolicySubscriber[]

  it.each(names)("%s follows its policy for a marketplace order", async (name) => {
    const skips = await skipsMarketplaceOrder(containerOf({ metadata: MARK }), name, "order_1")
    expect(skips).toBe(SUBSCRIBER_POLICY[name] !== "run")
  })

  it.each(names)("%s acts on any other order", async (name) => {
    expect(await skipsMarketplaceOrder(containerOf({}), name, "order_1")).toBe(false)
  })

  it("invoices a marketplace order only where the shop chose its invoices to be ours", async () => {
    const ours = containerOf({ metadata: MARK, invoice_by: "ours" })
    expect(await skipsMarketplaceOrder(ours, "einvoice-queue", "order_1")).toBe(false)
    const external = containerOf({ metadata: MARK })
    expect(await skipsMarketplaceOrder(external, "einvoice-queue", "order_1")).toBe(true)
  })

  it("leaves an order already invoiced elsewhere to it: a number typed, not ours (review O1)", async () => {
    const typed = containerOf({ metadata: MARK, invoice_by: "ours", typed: true })
    expect(await skipsMarketplaceOrder(typed, "einvoice-queue", "order_1")).toBe(true)
  })

  it("leaves an order abroad to be invoiced elsewhere whatever the setting", async () => {
    const euro = containerOf({ metadata: MARK, invoice_by: "ours", currency_code: "eur" })
    expect(await skipsMarketplaceOrder(euro, "einvoice-queue", "order_1")).toBe(true)
    const germany = containerOf({ metadata: MARK, invoice_by: "ours", country_code: "de" })
    expect(await skipsMarketplaceOrder(germany, "einvoice-queue", "order_1")).toBe(true)
  })
})

describe("the subscribers that skip", () => {
  beforeEach(() => {
    sendMessage.mockReset()
    sendConversions.mockReset()
  })

  it("sends no 'siparişiniz alındı' and no conversion for a marketplace order", async () => {
    const args = { event: { name: "order.placed", data: { id: "order_1" } }, pluginOptions: {} }
    await placed({ ...args, container: containerOf({ metadata: MARK }) })
    await conversions({ ...args, container: containerOf({ metadata: MARK }) })
    expect(sendMessage).not.toHaveBeenCalled()
    expect(sendConversions).not.toHaveBeenCalled()
    await placed({ ...args, container: containerOf({}) })
    await conversions({ ...args, container: containerOf({}) })
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sendConversions).toHaveBeenCalledTimes(1)
  })
})
