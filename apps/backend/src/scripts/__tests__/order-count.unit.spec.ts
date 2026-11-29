import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { orderCountResultSchema, readTenantResult } from "@qticaret/types/control-plane"
import orderCount, { countAllOrders } from "../order-count"

function containerWith(answer: { data: unknown[]; metadata?: { count?: number } }) {
  const graph = jest.fn().mockResolvedValue(answer)
  return {
    graph,
    container: {
      resolve: (key: string) => {
        expect(key).toBe(ContainerRegistrationKeys.QUERY)
        return { graph }
      },
    },
  }
}

describe("tenant:order-count (F16.11)", () => {
  it("counts every placed order, archived and cancelled too, never a draft", async () => {
    const { graph, container } = containerWith({
      data: [{ id: "order_1" }],
      metadata: { count: 7 },
    })
    expect(await countAllOrders(container)).toBe(7)
    expect(graph).toHaveBeenCalledWith(
      expect.objectContaining({ entity: "order", filters: { is_draft_order: false } })
    )
  })

  it("prints one result line the control plane reads", async () => {
    const { container } = containerWith({ data: [], metadata: { count: 0 } })
    const write = jest.spyOn(process.stdout, "write").mockImplementation(() => true)
    try {
      await orderCount({ container } as never)
      const printed = write.mock.calls.map((call) => String(call[0])).join("")
      expect(orderCountResultSchema.parse(readTenantResult(printed))).toEqual({
        status: "counted",
        orders: 0,
      })
    } finally {
      write.mockRestore()
    }
  })
})
