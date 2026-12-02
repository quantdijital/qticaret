import { describe, expect, it, vi } from "vitest"
import { STATES_PER_CALL, createStatesBatcher } from "./listing-states-batch"
import type { ProductListingState } from "./listings-api"

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: vi.fn() } } }))

const state = (id: string): ProductListingState => ({
  product_id: id,
  statuses: { active: 1 },
  dirty: false,
  remote_differs: false,
  remote_category_override: null,
  last_issue: null,
})

describe("the listing badges' batch", () => {
  it("asks a page's rows in one call a channel and gives each its own answer", async () => {
    const fetch = vi.fn((_channel: string, ids: readonly string[]) =>
      Promise.resolve(ids.filter((id) => id !== "prod_none").map(state))
    )
    const stateOf = createStatesBatcher(fetch)
    const [a, b, none, other] = await Promise.all([
      stateOf("trendyol", "prod_a"),
      stateOf("trendyol", "prod_b"),
      stateOf("trendyol", "prod_none"),
      stateOf("n11", "prod_a"),
    ])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenCalledWith("trendyol", ["prod_a", "prod_b", "prod_none"])
    expect(fetch).toHaveBeenCalledWith("n11", ["prod_a"])
    expect(a?.product_id).toBe("prod_a")
    expect(b?.product_id).toBe("prod_b")
    expect(other?.product_id).toBe("prod_a")
    // A product never listed has no badge
    expect(none).toBeNull()
  })

  it("splits more ids than a call takes", async () => {
    const fetch = vi.fn((_channel: string, ids: readonly string[]) =>
      Promise.resolve(ids.map(state))
    )
    const stateOf = createStatesBatcher(fetch)
    const ids = Array.from({ length: STATES_PER_CALL + 5 }, (_, index) => `prod_${String(index)}`)
    await Promise.all(ids.map((id) => stateOf("trendyol", id)))
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[0]?.[1]).toHaveLength(STATES_PER_CALL)
    expect(fetch.mock.calls[1]?.[1]).toHaveLength(5)
  })

  it("fails every row of a batch whose call failed, and starts afresh after", async () => {
    const fetch = vi
      .fn<(channel: string, ids: readonly string[]) => Promise<ProductListingState[]>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce([state("prod_a")])
    const stateOf = createStatesBatcher(fetch)
    await expect(
      Promise.all([stateOf("trendyol", "prod_a"), stateOf("trendyol", "prod_b")])
    ).rejects.toThrow("down")
    await expect(stateOf("trendyol", "prod_a")).resolves.toMatchObject({ product_id: "prod_a" })
  })
})
