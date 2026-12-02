import { placedOrderOf } from "../orders-reads"

const listMarketplaceChannels = jest.fn<Promise<unknown[]>, unknown[]>()
jest.mock("../listings-context", () => ({
  marketplaceOf: () => ({ listMarketplaceChannels }),
}))

const raw = jest.fn<Promise<unknown>, [string, unknown[]]>(() =>
  Promise.resolve({ rows: [{ id: "order_1" }] })
)
const container = { resolve: () => ({ raw }) } as never

beforeEach(() => {
  raw.mockClear()
  listMarketplaceChannels.mockReset()
})

/** Review C1-1 and the 2026-12-02 security review: bound only within the channel's sales channel. */
describe("placedOrderOf", () => {
  it("looks only among the orders of the channel's own sales channel", async () => {
    listMarketplaceChannels.mockResolvedValue([{ sales_channel_id: "sc_ty" }])
    expect(await placedOrderOf(container, "trendyol", "900")).toBe("order_1")
    const [sql, values] = raw.mock.calls[0] ?? ["", []]
    expect(sql).toContain("sales_channel_id = ?")
    expect(values).toEqual(["sc_ty", "900", "trendyol"])
  })

  it("binds nothing while the channel has no sales channel", async () => {
    listMarketplaceChannels.mockResolvedValue([{ sales_channel_id: null }])
    expect(await placedOrderOf(container, "trendyol", "900")).toBeNull()
    listMarketplaceChannels.mockResolvedValue([])
    expect(await placedOrderOf(container, "trendyol", "900")).toBeNull()
    expect(raw).not.toHaveBeenCalled()
  })
})
