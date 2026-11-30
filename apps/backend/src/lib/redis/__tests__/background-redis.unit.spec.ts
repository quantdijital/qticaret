import { randomUUID } from "node:crypto"
import path from "node:path"
import Redis from "ioredis"
import { redisModuleOptions } from "../background"

// Two shops on one Redis, each with Medusa's own Redis event bus as the
// helper configures it: an event one emits reaches its own subscriber and
// never the other's. Runs where TEST_REDIS_URL is set (CI's unit jobs; any
// throwaway Redis locally), skipped elsewhere
const redisUrl = process.env["TEST_REDIS_URL"]
const describeRedis = redisUrl === undefined ? describe.skip : describe

const silent = {
  warn: () => undefined,
  error: () => undefined,
  info: () => undefined,
  debug: () => undefined,
}

interface Bus {
  subscribe(event: string, handler: (data: unknown) => Promise<void>): unknown
  emit(message: { name: string; data: unknown }): Promise<void>
  __hooks: { onApplicationStart(): Promise<void>; onApplicationPrepareShutdown(): Promise<void> }
  queue_: { close(): Promise<void> }
}

type Loader = (args: {
  container: { register(values: Record<string, { resolve(): unknown }>): void }
  logger: typeof silent
  options: object
}) => Promise<void>
type BusClass = new (deps: object, options: object, declaration: object) => Bus

// The module's code as it runs (Medusa does not export the service by name)
const packageDir = (name: string, from: string) =>
  path.dirname(require.resolve(name, { paths: [path.dirname(require.resolve(from))] }))

interface Shop {
  bus: Bus
  close: () => Promise<void>
}

async function startBus(namespace: string): Promise<Shop> {
  const options = redisModuleOptions(redisUrl ?? "", namespace).eventBus
  const dir = packageDir("@medusajs/event-bus-redis", "@medusajs/medusa/event-bus-redis")
  const loader = ((await import(path.join(dir, "loaders/index.js"))) as { default: Loader }).default
  const Service = (
    (await import(path.join(dir, "services/event-bus-redis.js"))) as { default: BusClass }
  ).default
  // The loader registers awilix values; the service takes them as they resolve
  const registered: Record<string, unknown> = {}
  const container = {
    register: (values: Record<string, { resolve(): unknown }>) => {
      for (const [key, value] of Object.entries(values)) {
        registered[key] = value.resolve()
      }
    },
  }
  await loader({ container, logger: silent, options })
  const bus = new Service({ logger: silent, ...registered }, options, {
    scope: "internal",
    resolve: "@medusajs/medusa/event-bus-redis",
    options,
  })
  await bus.__hooks.onApplicationStart()
  const connection = registered["eventBusRedisConnection"] as Redis
  return {
    bus,
    close: async () => {
      await bus.__hooks.onApplicationPrepareShutdown()
      await bus.queue_.close()
      connection.disconnect()
    },
  }
}

describeRedis("Medusa's Redis event bus, two shops on one Redis (F16)", () => {
  const run = randomUUID().slice(0, 8)
  const namespaces = [`test-${run}-a`, `test-${run}-b`]

  afterAll(async () => {
    // The queues' keys go with the run
    const client = new Redis(redisUrl ?? "")
    for (const namespace of namespaces) {
      const keys = await client.keys(`qt:bull:${namespace}:*`)
      if (keys.length > 0) {
        await client.del(...keys)
      }
    }
    await client.quit()
  })

  it("delivers a shop's event to its own subscriber only", async () => {
    const [a, b] = (await Promise.all(namespaces.map(startBus))) as [Shop, Shop]
    try {
      const seen: string[] = []
      let delivered: () => void = () => undefined
      const done = new Promise<void>((resolve) => (delivered = resolve))
      a.bus.subscribe("qt.test", () => {
        seen.push("a")
        delivered()
        return Promise.resolve()
      })
      b.bus.subscribe("qt.test", () => {
        seen.push("b")
        return Promise.resolve()
      })
      // Several events: with one shared queue, b's worker would take some
      for (let i = 0; i < 5; i++) {
        await a.bus.emit({ name: "qt.test", data: { i } })
      }
      await done
      // Time for b's worker to take any job it could see
      await new Promise((resolve) => setTimeout(resolve, 1500))
      expect(seen.filter((shop) => shop === "a")).toHaveLength(5)
      expect(seen).not.toContain("b")
    } finally {
      await Promise.all([a.close(), b.close()])
    }
  }, 20_000)
})
