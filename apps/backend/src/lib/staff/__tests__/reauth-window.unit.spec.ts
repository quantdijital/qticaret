import Redis from "ioredis"
import { randomUUID } from "node:crypto"
import {
  APP_REAUTH_WINDOW_MS,
  REAUTH_WINDOW_MS,
  createMemoryReauthWindowStore,
  createRedisReauthWindowStore,
} from "../reauth-window"
import type { ReauthWindowStore } from "../reauth-window"

// The Redis store runs where TEST_REDIS_URL is set (CI's unit jobs; any
// throwaway Redis locally), skipped elsewhere
const redisUrl = process.env["TEST_REDIS_URL"]

function behaves(name: string, make: () => ReauthWindowStore, skip = false) {
  ;(skip ? describe.skip : describe)(`${name} step-up window store`, () => {
    it("keeps each session's proof and end, drops one session, then all of the member's", async () => {
      const store = make()
      const at = Date.now()
      await store.grant("user_1", "s1", at)
      await store.grant("user_1", "s2", at + 1)
      await store.grant("user_2", "s1", at + 2)

      expect(await store.entry("user_1", "s1")).toEqual({
        provedAt: at,
        until: at + REAUTH_WINDOW_MS,
      })
      expect(await store.entry("user_1", "s3")).toBeNull()
      await store.endSession("user_1", "s1")
      expect(await store.entry("user_1", "s1")).toBeNull()
      expect((await store.entry("user_1", "s2"))?.provedAt).toBe(at + 1)
      expect(await store.epoch("user_1")).toBeNull()
      await store.endAll("user_1", at + 10)
      expect(await store.entry("user_1", "s2")).toBeNull()
      expect(await store.epoch("user_1")).toBe(at + 10)
      expect((await store.entry("user_2", "s1"))?.provedAt).toBe(at + 2)
      expect(await store.epoch("user_2")).toBeNull()
    })

    it("opens afresh on a new proof", async () => {
      const store = make()
      const at = Date.now()
      await store.grant("user_1", "s1", at)
      await store.grant("user_1", "s1", at + 5_000)

      expect(await store.entry("user_1", "s1")).toEqual({
        provedAt: at + 5_000,
        until: at + 5_000 + REAUTH_WINDOW_MS,
      })
    })

    it("keeps an app session's window four hours, apart from the web's; all end together", async () => {
      const store = make()
      const at = Date.now()
      await store.grant("user_1", "s1", at, "app")
      await store.grant("user_1", "s1", at, "web")

      expect(await store.entry("user_1", "s1", "app")).toEqual({
        provedAt: at,
        until: at + APP_REAUTH_WINDOW_MS,
      })
      expect((await store.entry("user_1", "s1"))?.until).toBe(at + REAUTH_WINDOW_MS)
      await store.endSession("user_1", "s1")
      expect(await store.entry("user_1", "s1", "app")).not.toBeNull()
      await store.endAll("user_1", at + 10)
      expect(await store.entry("user_1", "s1", "app")).toBeNull()
    })
  })
}

behaves("the memory", createMemoryReauthWindowStore)

let client: Redis | undefined
behaves(
  "the Redis",
  () => {
    client ??= new Redis(redisUrl ?? "", { maxRetriesPerRequest: 1 })
    return createRedisReauthWindowStore(client, `qt:test:${randomUUID()}:`)
  },
  redisUrl === undefined
)

afterAll(async () => {
  await client?.quit()
})
