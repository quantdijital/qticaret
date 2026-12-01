import { isProviderError } from "../../../errors"
import { DEFAULT_TRENDYOL_LIMITS, createRateLimiter } from "../rate-limit"

describe("Trendyol rate limiter (adr/0092 §8)", () => {
  const clock = () => {
    let now = 0
    const slept: number[] = []
    return {
      now: () => now,
      sleep: (ms: number) => {
        slept.push(ms)
        now += ms
        return Promise.resolve()
      },
      advance: (ms: number) => {
        now += ms
      },
      slept,
    }
  }

  it("defaults to the lowest tier", () => {
    expect(createRateLimiter().limits).toEqual(DEFAULT_TRENDYOL_LIMITS)
    expect(DEFAULT_TRENDYOL_LIMITS.claims_action).toBe(5)
  })

  it("lets a minute's calls through, then spaces the next ones", async () => {
    const time = clock()
    const limiter = createRateLimiter({
      limits: { orders: 3 },
      maxWaitMs: 60_000,
      now: time.now,
      sleep: time.sleep,
    })

    for (let call = 0; call < 3; call += 1) {
      await limiter.take("1", "orders")
    }
    expect(time.slept).toEqual([])

    await limiter.take("1", "orders")
    // A token every 20 s at three a minute
    expect(time.slept).toEqual([20_000])
  })

  it("keeps sellers and groups apart", async () => {
    const time = clock()
    const limiter = createRateLimiter({
      limits: { orders: 1, catalog: 1 },
      now: time.now,
      sleep: time.sleep,
    })

    await limiter.take("1", "orders")
    await limiter.take("2", "orders")
    await limiter.take("1", "catalog")

    expect(time.slept).toEqual([])
  })

  it("refills over time", async () => {
    const time = clock()
    const limiter = createRateLimiter({ limits: { orders: 2 }, now: time.now, sleep: time.sleep })

    await limiter.take("1", "orders")
    await limiter.take("1", "orders")
    time.advance(30_000)
    await limiter.take("1", "orders")

    expect(time.slept).toEqual([])
  })

  it("queues callers who wait together rather than letting them race", async () => {
    const time = clock()
    const waits: number[] = []
    // Time stands still: both callers wait at once
    const sleepy = createRateLimiter({
      limits: { orders: 6 },
      maxWaitMs: 60_000,
      now: time.now,
      sleep: (ms) => {
        waits.push(ms)
        return Promise.resolve()
      },
    })
    for (let call = 0; call < 6; call += 1) {
      await sleepy.take("1", "orders")
    }
    await Promise.all([sleepy.take("1", "orders"), sleepy.take("1", "orders")])

    // Ten seconds a token: the second waiter is promised the one after
    expect(waits).toEqual([10_000, 20_000])
  })

  it("fails a wait longer than allowed as rate_limited, for the job to retry", async () => {
    const time = clock()
    const limiter = createRateLimiter({
      limits: { claims_action: 1 },
      maxWaitMs: 5_000,
      now: time.now,
      sleep: time.sleep,
    })
    await limiter.take("1", "claims_action")

    const error: unknown = await limiter
      .take("1", "claims_action")
      .catch((caught: unknown) => caught)

    expect(isProviderError(error) && [error.providerCode, error.retryable]).toEqual([
      "rate_limited",
      true,
    ])
    expect(isProviderError(error) && error.retryAfterMs).toBe(60_000)
  })

  it("refuses a limit that is not a positive whole number", () => {
    expect(() => createRateLimiter({ limits: { orders: 0 } })).toThrow("orders")
  })
})
