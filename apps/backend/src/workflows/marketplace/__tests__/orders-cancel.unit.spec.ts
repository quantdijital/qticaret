import { cancelBoundOrder } from "../orders-cancel"
import type { OrderContext } from "../orders-import"
import type { OrderRow } from "../orders-rows"

const cancelRun = jest.fn<Promise<unknown>, unknown[]>(() => Promise.resolve({}))
jest.mock("@medusajs/medusa/core-flows", () => ({
  ...jest.requireActual<object>("@medusajs/medusa/core-flows"),
  cancelOrderWorkflow: () => ({ run: (...args: unknown[]) => cancelRun(...args) }),
}))
const reportIssues = jest.fn<Promise<unknown>, unknown[]>(() => Promise.resolve([]))
jest.mock("../issues", () => ({ reportIssues: (...args: unknown[]) => reportIssues(...args) }))
const service = { updateMarketplaceOrders: jest.fn(), noteOrderAttempt: jest.fn() }
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const ROW: OrderRow & { order_id: string } = {
  id: "mpo_1",
  remote_order_number: "TY-9",
  order_id: "order_1",
  state: "open",
}

const contextOf = (providers: string[]): OrderContext =>
  ({
    container: {
      resolve: () => ({
        graph: () =>
          Promise.resolve({
            data: [
              {
                id: "order_1",
                status: "pending",
                payment_collections: [
                  { payments: providers.map((provider_id) => ({ provider_id })) },
                ],
              },
            ],
          }),
      }),
    },
    channel: "trendyol",
    listingKey: "barcode",
    at: new Date(),
  }) as unknown as OrderContext

beforeEach(() => {
  cancelRun.mockClear()
  reportIssues.mockClear()
  service.updateMarketplaceOrders.mockClear()
})

describe("a marketplace cancel of a bound order (M3)", () => {
  it("cancels an order paid on the system provider, or not paid at all", async () => {
    await cancelBoundOrder(contextOf(["pp_system_default"]), ROW)
    await cancelBoundOrder(contextOf([]), ROW)
    expect(cancelRun).toHaveBeenCalledTimes(2)
    expect(service.updateMarketplaceOrders).toHaveBeenCalledWith(
      expect.objectContaining({ id: "mpo_1", state: "cancelled" })
    )
    expect(reportIssues).not.toHaveBeenCalled()
  })

  it("neither cancels nor refunds an order with another provider's payment, and says so", async () => {
    await cancelBoundOrder(contextOf(["pp_system_default", "pp_iyzico_iyzico"]), ROW)
    expect(cancelRun).not.toHaveBeenCalled()
    expect(service.updateMarketplaceOrders).not.toHaveBeenCalled()
    expect(reportIssues).toHaveBeenCalledWith(expect.anything(), "trendyol", [
      expect.objectContaining({ subject_id: "TY-9", trigger: "order_import_failed" }),
    ])
  })
})
