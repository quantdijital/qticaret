import { queueFromPanel } from "../fulfillment-queue"

const skips = jest.fn()
const locked = jest.fn()
jest.mock("../orders-channel", () => ({
  skipsMarketplaceOrder: (...args: unknown[]) => skips(...args) as unknown,
}))
jest.mock("../locks", () => ({
  underChannelLock: (_c: unknown, _ch: unknown, _k: unknown, work: () => Promise<unknown>) => {
    locked()
    return work()
  },
}))

const update = jest.fn()
let packages: Record<string, unknown>[] = []
jest.mock("../listings-context", () => ({
  listingSettings: () => Promise.resolve({ fulfillment_mode: "marketplace_label" }),
  marketplaceOf: () => ({
    listMarketplaceOrders: () => Promise.resolve([{ id: "mpo_1", channel: "trendyol" }]),
    listMarketplacePackages: () => Promise.resolve(packages),
    updateMarketplacePackages: (...args: unknown[]) => update(...args) as unknown,
  }),
}))

const pkg = (over: Record<string, unknown> = {}) => ({
  id: "mpkg_1",
  stage: "picking",
  superseded_by: null,
  last_pushed_status: "picking",
  push_target: null,
  invoice_number: null,
  invoice_id: null,
  fulfillment_mode: "marketplace_label",
  fulfillment_id: null,
  ...over,
})

const container = {} as never

beforeEach(() => {
  skips.mockReset()
  locked.mockReset()
  update.mockReset().mockResolvedValue(undefined)
  packages = [pkg()]
})

describe("a typed invoice number (T-P7b, review O1)", () => {
  it("is taken where the shop invoices elsewhere, decided under the channel's key", async () => {
    skips.mockResolvedValue(true)
    expect(await queueFromPanel(container, "order_1", "invoiced", "EXT-1")).toBe(1)
    expect(locked).toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ id: "mpkg_1", invoice_number: "EXT-1", push_target: "invoiced" })
    )
  })

  it("is refused where our e-invoice gives the number", async () => {
    skips.mockResolvedValue(false)
    await expect(queueFromPanel(container, "order_1", "invoiced", "EXT-1")).rejects.toThrow(
      "marketplaces.invoice_is_ours"
    )
    expect(update).not.toHaveBeenCalled()
  })

  it("is refused once our invoice is on a package, whatever the setting says now", async () => {
    skips.mockResolvedValue(true)
    packages = [pkg({ invoice_id: "inv_1", invoice_number: "QTA1" })]
    await expect(queueFromPanel(container, "order_1", "invoiced", "EXT-1")).rejects.toThrow(
      "marketplaces.invoice_is_ours"
    )
    expect(update).not.toHaveBeenCalled()
  })

  it("does not ask for Picking", async () => {
    packages = [pkg({ stage: "created", last_pushed_status: null })]
    expect(await queueFromPanel(container, "order_1", "picking")).toBe(1)
    expect(skips).not.toHaveBeenCalled()
  })
})
