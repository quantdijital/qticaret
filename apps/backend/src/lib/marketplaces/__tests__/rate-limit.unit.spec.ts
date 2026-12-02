import { isProviderError } from "../../errors"
import { createChannelLimiter, createMemoryBucketStore } from "../rate-limit"

/**
 * adr/0092 §8: the server and the worker spend one bucket. Two limiters
 * over one store stand for the two processes over Redis (the store's Lua
 * runs the same arithmetic as the memory store).
 */
describe("shared marketplace rate limit", () => {
  const time = () => {
    let now = 0
    const slept: number[] = []
    return {
      now: () => now,
      sleep: (ms: number) => {
        slept.push(ms)
        now += ms
        return Promise.resolve()
      },
      slept,
    }
  }

  it("spends one bucket from two processes", async () => {
    const clock = time()
    const store = createMemoryBucketStore()
    const options = {
      limits: { orders: 2 },
      maxWaitMs: 60_000,
      now: clock.now,
      sleep: clock.sleep,
      store,
    }
    const server = createChannelLimiter("n11", { orders: 30 }, options)
    const worker = createChannelLimiter("n11", { orders: 30 }, options)

    await server.take("seller", "orders")
    await worker.take("seller", "orders")
    expect(clock.slept).toEqual([])

    await server.take("seller", "orders")
    // Two a minute: the third call waits half a minute, whichever process makes it
    expect(clock.slept).toEqual([30_000])
  })

  it("keeps channels, accounts and groups apart", async () => {
    const clock = time()
    const store = createMemoryBucketStore()
    const options = { now: clock.now, sleep: clock.sleep, store }
    const trendyol = createChannelLimiter("trendyol", { orders: 1, catalog: 1 }, options)
    const n11 = createChannelLimiter("n11", { orders: 1 }, options)

    await trendyol.take("1", "orders")
    await trendyol.take("2", "orders")
    await trendyol.take("1", "catalog")
    await n11.take("1", "orders")

    expect(clock.slept).toEqual([])
  })

  it("refuses a wait past its ceiling without spending a token", async () => {
    const clock = time()
    const limiter = createChannelLimiter(
      "n11",
      { orders: 1 },
      { maxWaitMs: 1_000, now: clock.now, sleep: clock.sleep }
    )
    await limiter.take("1", "orders")

    const refused: unknown = await limiter.take("1", "orders").catch((error: unknown) => error)

    expect(isProviderError(refused) && [refused.provider, refused.providerCode]).toEqual([
      "n11",
      "rate_limited",
    ])
    // Nothing was promised: a minute later the token is there at once
    await clock.sleep(60_000)
    clock.slept.length = 0
    await limiter.take("1", "orders")
    expect(clock.slept).toEqual([])
  })

  it("lists its groups for the adapter's contract", () => {
    const limiter = createChannelLimiter("n11", { orders: 10, catalog: 5 })
    expect(limiter.groups).toEqual([
      { group: "orders", perMinute: 10 },
      { group: "catalog", perMinute: 5 },
    ])
  })
})
