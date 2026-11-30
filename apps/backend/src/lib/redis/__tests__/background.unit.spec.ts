import { Modules, defineConfig } from "@medusajs/framework/utils"
import { shopNamespace } from ".."
import {
  bullPrefix,
  cacheNamespace,
  redisModuleOptions,
  redisModules,
  redisModulesOn,
  splitWithoutRedisModules,
} from "../background"

const REDIS = "redis://cache:6379"
const shopA = shopNamespace({ DATABASE_URL: "postgres://db.internal:5432/shop_a" }, undefined)
const shopB = shopNamespace({ DATABASE_URL: "postgres://db.internal:5432/shop_b" }, undefined)
const deployed = (tenant: string) =>
  shopNamespace(
    { DATABASE_URL: "postgres://pgbouncer:6432/x", NODE_ENV: "production", TENANT_ID: tenant },
    undefined
  )

/** Every prefix and namespace a shop's Redis modules write under. */
function namesOf(namespace: string): string[] {
  const { eventBus, workflowEngine, cache } = redisModuleOptions(REDIS, namespace)
  return [
    eventBus.queueOptions.prefix,
    eventBus.workerOptions.prefix,
    workflowEngine.redis.queueOptions.prefix,
    workflowEngine.redis.workerOptions.prefix,
    cache.namespace,
  ]
}

describe("Medusa's Redis modules (F16)", () => {
  describe("when they are on", () => {
    it("keeps the in-memory defaults without a Redis, deployed or not", () => {
      expect(redisModules({ NODE_ENV: "production" }, shopA)).toEqual([])
      expect(redisModules({ NODE_ENV: "development", MEDUSA_REDIS_MODULES: "on" }, shopA)).toEqual(
        []
      )
    })

    it("is on with a Redis once deployed (NODE_ENV unset counts as deployed)", () => {
      for (const NODE_ENV of ["production", "staging", undefined]) {
        expect(redisModulesOn({ REDIS_URL: REDIS, NODE_ENV })).toBe(true)
      }
    })

    it("stays off on a developer's machine and in tests unless asked for", () => {
      for (const NODE_ENV of ["development", "test"]) {
        expect(redisModulesOn({ REDIS_URL: REDIS, NODE_ENV })).toBe(false)
        expect(redisModules({ REDIS_URL: REDIS, NODE_ENV }, shopA)).toEqual([])
        expect(redisModulesOn({ REDIS_URL: REDIS, NODE_ENV, MEDUSA_REDIS_MODULES: "on" })).toBe(
          true
        )
      }
    })
  })

  describe("names", () => {
    it("puts every queue, worker and cache key under the shop's namespace", () => {
      for (const namespace of [shopA, deployed("t_01abc")]) {
        for (const name of namesOf(namespace)) {
          expect(name).toContain(`:${namespace}`)
        }
      }
    })

    it("gives an event bus queue and its worker the same prefix", () => {
      const bus = redisModuleOptions(REDIS, shopA).eventBus
      expect(bus.workerOptions.prefix).toBe(bus.queueOptions.prefix)
      expect(bus.queueOptions.prefix).toBe(bullPrefix(shopA))
    })

    it("never shares a prefix or namespace between two shops", () => {
      const pairs: [string, string][] = [
        [shopA, shopB],
        [deployed("t_a"), deployed("t_b")],
        // Locally provisioned shops share a Redis db and differ by database
        [
          shopNamespace({ DATABASE_URL: "postgres://u:p@localhost:55432/shop_one" }, undefined),
          shopNamespace({ DATABASE_URL: "postgres://u:p@localhost:55432/shop_two" }, undefined),
        ],
      ]
      for (const [a, b] of pairs) {
        const namesA = namesOf(a)
        for (const name of namesOf(b)) {
          expect(namesA).not.toContain(name)
          // BullMQ keys are `<prefix>:<queue>:…`: neither prefix may start the other's keys
          for (const other of namesA) {
            expect(`${name}:`.startsWith(`${other}:`)).toBe(false)
          }
        }
      }
    })

    it("names the families as docs/08 lists them", () => {
      expect(bullPrefix("t_a")).toBe("qt:bull:t_a")
      expect(cacheNamespace("t_a")).toBe("qt:cache:t_a")
    })
  })

  it("drops completed event jobs at once and failed ones within 3 days, 1000 at most", () => {
    expect(redisModuleOptions(REDIS, shopA).eventBus.jobOptions).toEqual({
      removeOnComplete: true,
      removeOnFail: { age: 3 * 24 * 60 * 60, count: 1000 },
    })
  })

  it("passes the named options as the modules' own", () => {
    const options = redisModuleOptions(REDIS, shopA)
    expect(redisModules({ REDIS_URL: REDIS, NODE_ENV: "production" }, shopA)).toEqual([
      { resolve: "@medusajs/medusa/event-bus-redis", options: options.eventBus },
      { resolve: "@medusajs/medusa/workflow-engine-redis", options: options.workflowEngine },
      { resolve: "@medusajs/medusa/cache-redis", options: options.cache },
    ])
  })

  it("puts the event bus, workflow engine and cache on the shop's own Redis when given", () => {
    const EVENTS = "redis://qt-s482913-redis:6379"
    const options = redisModuleOptions(REDIS, shopA, EVENTS)
    expect(options.eventBus.redisUrl).toBe(EVENTS)
    expect(options.workflowEngine.redis.redisUrl).toBe(EVENTS)
    // The cache's invalidation is a SCAN, which a shop's ACL user on the shared Redis may not run
    expect(options.cache.redisUrl).toBe(EVENTS)
    // The names stay the shop's either way
    expect(options.eventBus.queueOptions.prefix).toBe(bullPrefix(shopA))
    expect(
      redisModules({ REDIS_URL: REDIS, EVENTS_REDIS_URL: EVENTS, NODE_ENV: "production" }, shopA)
    ).toEqual([
      { resolve: "@medusajs/medusa/event-bus-redis", options: options.eventBus },
      { resolve: "@medusajs/medusa/workflow-engine-redis", options: options.workflowEngine },
      { resolve: "@medusajs/medusa/cache-redis", options: options.cache },
    ])
    // Unset: today's one Redis
    expect(redisModuleOptions(REDIS, shopA).eventBus.redisUrl).toBe(REDIS)
    expect(redisModuleOptions(REDIS, shopA).cache.redisUrl).toBe(REDIS)
  })

  it("replaces Medusa's in-memory event bus, workflow engine and cache", () => {
    const config = defineConfig({
      projectConfig: { databaseUrl: "postgres://db.internal:5432/shop_a", http: {} as never },
      modules: redisModules({ REDIS_URL: REDIS, NODE_ENV: "production" }, shopA),
    })
    const modules = config.modules as Record<string, { resolve?: string }>
    expect(modules[Modules.EVENT_BUS]?.resolve).toBe("@medusajs/medusa/event-bus-redis")
    expect(modules[Modules.WORKFLOW_ENGINE]?.resolve).toBe("@medusajs/medusa/workflow-engine-redis")
    expect(modules[Modules.CACHE]?.resolve).toBe("@medusajs/medusa/cache-redis")
  })

  describe("split processes", () => {
    it("refuses server or worker without the Redis event bus once deployed", () => {
      for (const mode of ["server", "worker"]) {
        expect(splitWithoutRedisModules({ MEDUSA_WORKER_MODE: mode, NODE_ENV: "production" })).toBe(
          true
        )
        expect(
          splitWithoutRedisModules({
            MEDUSA_WORKER_MODE: mode,
            NODE_ENV: "production",
            REDIS_URL: REDIS,
          })
        ).toBe(false)
      }
    })

    it("refuses a worker without them on a developer's machine too", () => {
      const local = { MEDUSA_WORKER_MODE: "worker", NODE_ENV: "development", REDIS_URL: REDIS }
      expect(splitWithoutRedisModules(local)).toBe(true)
      expect(splitWithoutRedisModules({ ...local, MEDUSA_REDIS_MODULES: "on" })).toBe(false)
    })

    it("lets Medusa's CLI scripts run locally: they set MEDUSA_WORKER_MODE=server themselves", () => {
      for (const NODE_ENV of ["development", "test"]) {
        expect(splitWithoutRedisModules({ MEDUSA_WORKER_MODE: "server", NODE_ENV })).toBe(false)
        expect(
          splitWithoutRedisModules({ MEDUSA_WORKER_MODE: "server", NODE_ENV, REDIS_URL: REDIS })
        ).toBe(false)
      }
    })

    it("lets one shared process run without", () => {
      expect(splitWithoutRedisModules({ NODE_ENV: "development" })).toBe(false)
      expect(splitWithoutRedisModules({ MEDUSA_WORKER_MODE: "shared" })).toBe(false)
    })
  })
})
