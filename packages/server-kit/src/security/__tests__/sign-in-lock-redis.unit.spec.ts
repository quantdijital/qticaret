import { randomUUID } from "node:crypto"
import Redis from "ioredis"
import { createRedisSignInLockStore } from "../sign-in-lock"
import type { SignInLockStore } from "../sign-in-lock"

// The Lua steps against a real Redis when TEST_REDIS_URL is set (CI's Redis
// service); locally TEST_REDIS_URL=redis://localhost:56379/15
const redisUrl = process.env["TEST_REDIS_URL"]
const withRedis = redisUrl === undefined ? describe.skip : describe

const MINUTE = 60_000

withRedis("createRedisSignInLockStore on Redis", () => {
  let redis: Redis
  let store: SignInLockStore
  let prefix: string

  beforeAll(() => {
    redis = new Redis(redisUrl ?? "", { maxRetriesPerRequest: 1 })
    prefix = `qt:test:${randomUUID()}:`
    store = createRedisSignInLockStore(redis, prefix)
  })

  afterAll(async () => {
    const keys = await redis.keys(`${prefix}*`)
    if (keys.length > 0) {
      await redis.del(...keys)
    }
    await redis.quit()
  })

  it("locks at the eleventh attempt, refuses without a change, steps up and caps", async () => {
    for (let index = 0; index < 10; index++) {
      expect(await store.attempt("k", 1000)).toMatchObject({ allowed: true, lockMs: 0 })
    }
    expect(await store.attempt("k", 1000)).toEqual({ allowed: true, failures: 11, lockMs: MINUTE })
    const ttl = await redis.pttl(`${prefix}signin:lock:k`)
    expect(await store.attempt("k", 31_000)).toEqual({ allowed: false, retryAfterMs: 30_000 })
    // A refused attempt leaves the count and its lapse alone
    expect(await redis.hget(`${prefix}signin:lock:k`, "f")).toBe("11")
    expect(await redis.pttl(`${prefix}signin:lock:k`)).toBeLessThanOrEqual(ttl)

    expect(await store.attempt("k", 61_000)).toMatchObject({ failures: 12, lockMs: 5 * MINUTE })
    expect(await store.attempt("k", 361_000)).toMatchObject({ lockMs: 30 * MINUTE })
    expect(await store.attempt("k", 2_161_000)).toMatchObject({ failures: 14, lockMs: 30 * MINUTE })
    expect(ttl).toBeGreaterThan(23 * 60 * MINUTE)
  })

  it("clears with the count it had, and claims a notice once", async () => {
    await store.attempt("c", 0)
    await store.attempt("c", 0)

    expect(await store.clear("c")).toBe(2)
    expect(await store.clear("c")).toBe(0)
    expect(await store.claimNotice("c", 0)).toBe(true)
    expect(await store.claimNotice("c", 0)).toBe(false)
  })
})
