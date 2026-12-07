import Redis from "ioredis"
import { randomUUID } from "node:crypto"
import { createMemoryReauthWindowStore, createRedisReauthWindowStore } from "../reauth-window"
import type { ReauthWindowStore } from "../reauth-window"

// The Redis store runs where TEST_REDIS_URL is set (CI's unit jobs; any
// throwaway Redis locally), skipped elsewhere
const redisUrl = process.env["TEST_REDIS_URL"]

function behaves(name: string, make: () => ReauthWindowStore, skip = false) {
  ;(skip ? describe.skip : describe)(`${name} step-up window store`, () => {
    it("keeps each session's end, drops one session, then all of the member's", async () => {
      const store = make()
      const until = Date.now() + 60_000
      await store.grant("user_1", "s1", until)
      await store.grant("user_1", "s2", until + 1)
      await store.grant("user_2", "s1", until + 2)

      expect(await store.until("user_1", "s1")).toBe(until)
      expect(await store.until("user_1", "s3")).toBeNull()
      await store.endSession("user_1", "s1")
      expect(await store.until("user_1", "s1")).toBeNull()
      expect(await store.until("user_1", "s2")).toBe(until + 1)
      await store.endAll("user_1")
      expect(await store.until("user_1", "s2")).toBeNull()
      expect(await store.until("user_2", "s1")).toBe(until + 2)
    })

    it("opens afresh on a new proof", async () => {
      const store = make()
      const until = Date.now() + 60_000
      await store.grant("user_1", "s1", until)
      await store.grant("user_1", "s1", until + 5_000)

      expect(await store.until("user_1", "s1")).toBe(until + 5_000)
    })
  })
}

behaves("the memory", createMemoryReauthWindowStore)

let client: Redis | undefined
behaves(
  "the Redis",
  () => {
    client ??= new Redis(redisUrl ?? "", { lazyConnect: false, maxRetriesPerRequest: 1 })
    return createRedisReauthWindowStore(client, `qt:test:${randomUUID()}:`)
  },
  redisUrl === undefined
)

afterAll(async () => {
  await client?.quit()
})
