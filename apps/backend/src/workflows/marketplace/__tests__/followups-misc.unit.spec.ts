import type { MarketplaceAdapter } from "../../../lib/marketplaces/adapter"
import { allPackagesClosed, stageOf } from "../../../lib/marketplaces/stages"
import { claimLineTitles } from "../claims-titles"
import { pushChannelPackages } from "../fulfillment-run"
import { wholePackagePlan } from "../steps/whole-package"

/**
 * Marketplace follow-ups (PR #646, #651, #652): an older marketplace order
 * without a shipping method ships on the system option; a package whose
 * cancel waits is not moved on; N11's status words; the claims list's
 * product names.
 */

const service = { listMarketplacePackages: jest.fn() }
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))
jest.mock("../locks", () => ({
  underChannelLock: (_c: unknown, _ch: unknown, _k: unknown, run: () => Promise<unknown>) => run(),
}))
jest.mock("../invoice-ours", () => ({ takeOurInvoices: () => Promise.resolve() }))
jest.mock("../issues", () => ({ reportIssues: jest.fn(), CHANNEL_NAMES: {} }))
const marketplaceOrder = jest.fn<Promise<boolean>, unknown[]>()
jest.mock("../orders-channel", () => ({
  isMarketplaceOrder: (...args: unknown[]) => marketplaceOrder(...args),
}))
const hasOption = jest.fn<Promise<boolean>, unknown[]>()
const systemOption = jest.fn<Promise<string>, unknown[]>()
jest.mock("../orders-shipping", () => ({
  hasShippingOption: (...args: unknown[]) => hasOption(...args),
  marketplaceShippingOptionId: (...args: unknown[]) => systemOption(...args),
}))

const container = { resolve: jest.fn() }

beforeEach(() => {
  jest.clearAllMocks()
})

describe("shipping an older marketplace order (T-P7a follow-up)", () => {
  const input = { order_id: "order_1", partial: false }

  it("leaves a shop order and a marketplace order with its method alone", async () => {
    marketplaceOrder.mockResolvedValueOnce(false)
    expect(await wholePackagePlan(container, input)).toEqual({ shipping_option_id: null })
    marketplaceOrder.mockResolvedValueOnce(true)
    hasOption.mockResolvedValueOnce(true)
    expect(await wholePackagePlan(container, input)).toEqual({ shipping_option_id: null })
    expect(systemOption).not.toHaveBeenCalled()
  })

  it("ships a marketplace order without a method on the system option", async () => {
    marketplaceOrder.mockResolvedValue(true)
    hasOption.mockResolvedValue(false)
    systemOption.mockResolvedValue("so_market")
    expect(await wholePackagePlan(container, input)).toEqual({ shipping_option_id: "so_market" })
  })

  it("refuses when the system option cannot be made, and a part shipment always", async () => {
    marketplaceOrder.mockResolvedValue(true)
    hasOption.mockResolvedValue(false)
    systemOption.mockRejectedValue(new Error("no warehouse"))
    await expect(wholePackagePlan(container, input)).rejects.toThrow("marketplaces.ship_no_method")
    await expect(wholePackagePlan(container, { ...input, partial: true })).rejects.toThrow(
      "marketplaces.ship_whole_package"
    )
  })
})

describe("a waiting seller cancel holds the package's pushes (T-P8 follow-up)", () => {
  it("asks only for packages without a cancel waiting", async () => {
    service.listMarketplacePackages.mockResolvedValue([])
    const adapter = { capabilities: () => ({}) } as unknown as MarketplaceAdapter
    await pushChannelPackages(container, "trendyol", adapter)
    const [filter] = service.listMarketplacePackages.mock.calls[0] as [Record<string, unknown>]
    expect(filter).toMatchObject({ push_target: { $ne: null }, cancel_request: null })
  })
})

describe("N11's status words (N11 follow-up)", () => {
  it("reads UnPicked as new again and Split as a divided package (PR #655 low)", () => {
    expect(stageOf("UnPicked")).toBe("created")
    expect(stageOf("UnSupplied")).toBe("unsupplied")
    expect(stageOf("Unpacked")).toBe("unpacked")
    expect(stageOf("Split")).toBe("unpacked")
    expect(stageOf("Bogus")).toBe("unknown")
  })

  it("keeps an order read only as split packages open; a cancel among them closes it", () => {
    expect(allPackagesClosed([{ stage: stageOf("Split") }, { stage: "unpacked" }])).toBe(false)
    expect(allPackagesClosed([{ stage: stageOf("Split") }, { stage: "cancelled" }])).toBe(true)
    expect(allPackagesClosed([{ stage: "cancelled" }])).toBe(true)
    expect(allPackagesClosed([{ stage: stageOf("Split") }, { stage: "created" }])).toBe(false)
  })
})

describe("the claims list's product names", () => {
  it("reads the bound units' lines once, the product's name before the line's own", async () => {
    const list = jest.fn(() =>
      Promise.resolve([
        { id: "ordli_1", title: "Satır", product_title: "Bıçak", variant_title: "20 cm" },
        { id: "ordli_2", title: "Satır 2", product_title: null, variant_title: null },
      ])
    )
    const titles = await claimLineTitles({ resolve: () => ({ listOrderLineItems: list }) }, [
      "ordli_1",
      null,
      "ordli_2",
      "ordli_1",
    ])
    expect(list).toHaveBeenCalledTimes(1)
    expect(list.mock.calls[0]).toEqual([
      { id: ["ordli_1", "ordli_2"] },
      expect.objectContaining({ take: null }),
    ])
    expect(titles.get("ordli_1")).toEqual({ product_title: "Bıçak", variant_title: "20 cm" })
    expect(titles.get("ordli_2")).toEqual({ product_title: "Satır 2", variant_title: null })
  })

  it("reads nothing when no unit is bound", async () => {
    const resolve = jest.fn()
    expect((await claimLineTitles({ resolve }, [null])).size).toBe(0)
    expect(resolve).not.toHaveBeenCalled()
  })
})
