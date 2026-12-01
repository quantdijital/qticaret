import { isProviderError } from "../../../errors"
import { DEFAULT_TRENDYOL_LIMITS, abortableWait, createRateLimiter } from "../rate-limit"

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

  it("stops waiting the moment its call is aborted, and hands the token back", async () => {
    const time = clock()
    const waits: number[] = []
    // The real timer, recorded: time itself stands still
    const limiter = createRateLimiter({
      limits: { orders: 1 },
      maxWaitMs: 300_000,
      now: time.now,
      sleep: (ms, signal) => {
        waits.push(ms)
        return abortableWait(ms, signal)
      },
    })
    await limiter.take("1", "orders")
    const started = Date.now()
    const abortedTake = async () => {
      const controller = new AbortController()
      const waiting = limiter
        .take("1", "orders", controller.signal)
        .catch((caught: unknown) => caught)
      controller.abort()
      return waiting
    }

    const first = await abortedTake()
    const second = await abortedTake()

    // The minute's timers were cleared, not sat out
    expect(Date.now() - started).toBeLessThan(5_000)
    expect(isProviderError(first) && first.providerCode).toBe("aborted")
    expect(isProviderError(second) && second.providerCode).toBe("aborted")
    // The first caller's token came back: the second waits one token's time, not two
    expect(waits).toEqual([60_000, 60_000])
    await expect(limiter.take("1", "orders", AbortSignal.abort())).rejects.toMatchObject({
      providerCode: "aborted",
    })
    expect(waits).toHaveLength(2)
  })

  it("gives the token back when the wait itself fails", async () => {
    const time = clock()
    let fail = true
    const waits: number[] = []
    const limiter = createRateLimiter({
      limits: { orders: 1 },
      maxWaitMs: 120_000,
      now: time.now,
      sleep: (ms) => {
        waits.push(ms)
        return fail ? Promise.reject(new Error("aborted")) : Promise.resolve()
      },
    })
    await limiter.take("1", "orders")

    await expect(limiter.take("1", "orders")).rejects.toThrow("aborted")
    fail = false
    await limiter.take("1", "orders")

    // Both waits are one token's time: the failed caller left no debt behind
    expect(waits).toEqual([60_000, 60_000])
  })

  it("refuses a limit that is not a positive whole number", () => {
    expect(() => createRateLimiter({ limits: { orders: 0 } })).toThrow("orders")
  })
})
