import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import type * as WriteLevels from "../../../stock/write-levels"
import { resolveStock } from "../stock-resolve"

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

const level = (stocked: number) => ({
  inventory_item_id: "iitem_1",
  required_quantity: 1,
  inventory: { location_levels: [{ location_id: "sloc_1", stocked_quantity: stocked }] },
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
