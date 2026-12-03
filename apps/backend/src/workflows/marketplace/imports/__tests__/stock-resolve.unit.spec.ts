import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import type * as WriteLevels from "../../../stock/write-levels"
import { resolveLockSeconds, resolveStock } from "../stock-resolve"

/**
 * PR #683 review C2: the shop's choice on an item whose listings wait for
 * stock. `marketplace` writes the marketplace's number to the warehouse
 * the channel sells from, then the listings go live; `ours` lets them go
 * live as they are. The zero guard is lifted and the choice audited.
 */

jest.mock("../../locks", () => ({
  underChannelLock: (_c: unknown, _ch: unknown, _k: unknown, work: () => Promise<unknown>) =>
    work(),
}))
const channelLocation = jest.fn<Promise<string | null>, unknown[]>()
jest.mock("../stock-ours", () => ({
  channelLocation: (...args: unknown[]) => channelLocation(...args),
}))
const writeRun = jest.fn<Promise<unknown>, [unknown]>()
jest.mock("../../../stock/write-levels", () => {
  const actual = jest.requireActual<typeof WriteLevels>("../../../stock/write-levels")
  // The catalog import composes it as a step; this file runs it
  const workflow = Object.assign(() => ({ run: writeRun }), {
    runAsStep: actual.writeStockLevelsWorkflow.runAsStep.bind(actual.writeStockLevelsWorkflow),
  })
  return { ...actual, writeStockLevelsWorkflow: workflow }
})

const run = {
  id: "mpimr_1",
  channel: "trendyol",
  status: "done",
  created_at: new Date(),
}
const heldItem = {
  id: "mpimi_1",
  run_id: "mpimr_1",
  remote_key: "G1",
  remote_state: "on_sale",
  status: "done",
  product_id: "prod_1",
  warnings: ["image_failed", "stock_mismatch"],
  variants: [{ listing_key: "B1", quantity: 3, our_quantity: 1 }],
}
let items: Record<string, unknown>[] = []
let levels: unknown[] = []
const updateListings = jest.fn<Promise<unknown>, unknown[]>()
const updateItems = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../../listings-context", () => ({
  marketplaceOf: () => ({
    listMarketplaceImportRuns: () => Promise.resolve([run]),
    listMarketplaceImportItems: () => Promise.resolve(items),
    listMarketplaceListings: () =>
      Promise.resolve([{ id: "mplst_1", variant_id: "v1", remote_key: "B1", status: "draft" }]),
    updateMarketplaceListings: (...args: unknown[]) => updateListings(...args),
    updateMarketplaceImportItems: (...args: unknown[]) => updateItems(...args),
  }),
}))

const record = jest.fn<Promise<{ id: string }>, [unknown]>()
const container = {
  resolve: (key: string) => {
    if (key === ContainerRegistrationKeys.QUERY) {
      return {
        graph: () =>
          Promise.resolve({
            data: [{ id: "v1", manage_inventory: true, inventory_items: levels }],
          }),
      }
    }
    if (key === AUDIT_LOG_MODULE) {
      return { record }
    }
    throw new Error(`unexpected ${key}`)
  },
}

const level = (stocked: number, reserved = 0) => ({
  inventory_item_id: "iitem_1",
  required_quantity: 1,
  inventory: {
    location_levels: [
      { location_id: "sloc_1", stocked_quantity: stocked, reserved_quantity: reserved },
    ],
  },
})

const choose = (use: "marketplace" | "ours") =>
  resolveStock(container, "trendyol", "mpimr_1", { item_ids: ["mpimi_1"], use }, "user_1")

beforeEach(() => {
  jest.clearAllMocks()
  items = [heldItem]
  levels = [level(1)]
  channelLocation.mockResolvedValue("sloc_1")
  record.mockResolvedValue({ id: "audit_1" })
  writeRun.mockResolvedValue({ result: {} })
})

describe("the shop's stock choice (review C2)", () => {
  it("writes the marketplace's number to the channel's warehouse, then goes live", async () => {
    const answer = await choose("marketplace")
    expect(writeRun).toHaveBeenCalledWith({
      input: {
        create: [],
        update: [{ inventory_item_id: "iitem_1", location_id: "sloc_1", stocked_quantity: 3 }],
        reason: "import",
        reference: "mpimr_1",
        actor_id: "user_1",
      },
    })
    expect(updateListings).toHaveBeenCalledWith([
      { id: "mplst_1", zero_guard: false, status: "active" },
    ])
    expect(updateItems).toHaveBeenCalledWith({
      id: "mpimi_1",
      warnings: ["image_failed", "stock_resolved"],
    })
    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: "marketplaces.import_stock_resolved",
      actor_id: "user_1",
      resource_id: "mpimr_1",
      changes: { use: "marketplace", items: ["mpimi_1"], levels: 1 },
    })
    expect(answer).toMatchObject({ updated: 1, kept: [] })
  })

  it("keeps what is reserved on top: the available number is the marketplace's", async () => {
    levels = [level(1, 2)]
    await choose("marketplace")
    const input = (writeRun.mock.calls[0]?.[0] as { input: { update: unknown[] } }).input
    // 3 on the marketplace, 2 reserved here: 5 stocked, 3 available (never below it)
    expect(input.update).toEqual([
      { inventory_item_id: "iitem_1", location_id: "sloc_1", stocked_quantity: 5 },
    ])
  })

  it("writes nothing when the level already makes the marketplace's number available", async () => {
    levels = [level(5, 2)]
    await choose("marketplace")
    expect(writeRun).not.toHaveBeenCalled()
    expect(record.mock.calls[0]?.[0]).toMatchObject({ changes: { levels: 0 } })
  })

  it("logs each item's choice as its stock is written, before the listings go live", async () => {
    items = [heldItem, { ...heldItem, id: "mpimi_2" }]
    updateListings.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("db down"))
    await expect(
      resolveStock(
        container,
        "trendyol",
        "mpimr_1",
        { item_ids: ["mpimi_1", "mpimi_2"], use: "marketplace" },
        "user_1"
      )
    ).rejects.toThrow("db down")
    expect(writeRun).toHaveBeenCalledTimes(2)
    expect(record.mock.calls.map((call) => (call[0] as { changes: unknown }).changes)).toEqual([
      expect.objectContaining({ items: ["mpimi_1"], levels: 1 }),
      expect.objectContaining({ items: ["mpimi_2"], levels: 1 }),
    ])
  })

  it("sizes the choice's lock to its batch", () => {
    expect(resolveLockSeconds(1)).toBeGreaterThanOrEqual(60)
    expect(resolveLockSeconds(200)).toBeGreaterThanOrEqual(600)
  })

  it("makes the level where the item has none at the warehouse", async () => {
    levels = [{ ...level(0), inventory: { location_levels: [] } }]
    await choose("marketplace")
    const input = (writeRun.mock.calls[0]?.[0] as { input: { create: unknown[] } }).input
    expect(input.create).toEqual([
      { inventory_item_id: "iitem_1", location_id: "sloc_1", stocked_quantity: 3 },
    ])
  })

  it("goes live with ours as it is when the shop says so, nothing written", async () => {
    await choose("ours")
    expect(channelLocation).not.toHaveBeenCalled()
    expect(writeRun).not.toHaveBeenCalled()
    expect(updateListings).toHaveBeenCalledWith([
      { id: "mplst_1", zero_guard: false, status: "active" },
    ])
    expect(record.mock.calls[0]?.[0]).toMatchObject({ changes: { use: "ours", levels: 0 } })
  })

  it("refuses the marketplace's number while the channel sells from no warehouse", async () => {
    channelLocation.mockResolvedValue(null)
    await expect(choose("marketplace")).rejects.toThrow("marketplaces.import_no_location")
    expect(updateListings).not.toHaveBeenCalled()
    expect(record).not.toHaveBeenCalled()
  })

  it("refuses an item that does not wait", async () => {
    items = [{ ...heldItem, warnings: ["stock_resolved"] }]
    await expect(choose("ours")).rejects.toThrow("marketplaces.import_stock_not_held")
  })

  it("leaves a kit's item waiting: its stock is not one number", async () => {
    levels = [level(1), { ...level(1), inventory_item_id: "iitem_2" }]
    const answer = await choose("marketplace")
    expect(writeRun).not.toHaveBeenCalled()
    expect(updateListings).not.toHaveBeenCalled()
    expect(answer).toMatchObject({ updated: 0, kept: [{ id: "mpimi_1", reason: "stock_kit" }] })
  })
})
