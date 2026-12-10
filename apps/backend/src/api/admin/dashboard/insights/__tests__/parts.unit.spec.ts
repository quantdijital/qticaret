import type { MedusaContainer } from "@medusajs/framework/types"
import { BUYER_BATCH } from "../../../reports/customers/read"
import { cartSources } from "../parts"

describe("the carts' traffic sources for the insights", () => {
  it("are asked a batch at a time, never in one 20,000-id query", async () => {
    const sourcesOf = jest.fn((ids: readonly string[]) =>
      Promise.resolve(new Map(ids.map((id) => [id, id.endsWith("0") ? "google" : "direct"])))
    )
    const scope = { resolve: () => ({ sourcesOf }) } as unknown as MedusaContainer
    const ids = Array.from({ length: BUYER_BATCH * 2 + 7 }, (_, i) => `cart_${String(i)}`)
    const found = await cartSources(scope, ids)
    expect(sourcesOf).toHaveBeenCalledTimes(3)
    for (const [batch] of sourcesOf.mock.calls) {
      expect(batch.length).toBeLessThanOrEqual(BUYER_BATCH)
    }
    expect(found.size).toBe(ids.length)
    expect(found.get("cart_10")).toBe("google")
  })

  it("asks nothing for no carts", async () => {
    const sourcesOf = jest.fn()
    const scope = { resolve: () => ({ sourcesOf }) } as unknown as MedusaContainer
    expect((await cartSources(scope, [])).size).toBe(0)
    expect(sourcesOf).not.toHaveBeenCalled()
  })
})
