import { Modules } from "@medusajs/framework/utils"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { FEED_ALERTS_CREATED, createFeedAlerts } from "../feed-alerts"

const SRC = join(__dirname, "../../..")

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (name === "__tests__" || name === "node_modules") {
      return []
    }
    return statSync(path).isDirectory() ? sources(path) : path.endsWith(".ts") ? [path] : []
  })
}

describe("the bell is written in one place (adr/0094 §3)", () => {
  it("leaves no file but feed-alerts.ts writing to the feed itself", () => {
    const writers = sources(SRC)
      .filter((path) => {
        const text = readFileSync(path, "utf8")
        return text.includes("createNotifications") && text.includes('channel: "feed"')
      })
      .map((path) => relative(SRC, path))
    // A new bell alert goes through createFeedAlerts, so its push comes with it
    expect(writers).toEqual(["lib/notifications/feed-alerts.ts"])
  })
})

function containerWith(created: unknown, emit = jest.fn().mockResolvedValue(undefined)) {
  const createNotifications = jest.fn().mockResolvedValue(created)
  const container = {
    resolve: (key: string): unknown =>
      key === Modules.NOTIFICATION ? { createNotifications } : { emit },
  }
  return { container, createNotifications, emit }
}

describe("createFeedAlerts", () => {
  it("writes to the feed and hands the rows it made to the push", async () => {
    const { container, createNotifications, emit } = containerWith([{ id: "noti_1" }])

    await createFeedAlerts(container, [{ trigger_type: "stock.low", idempotency_key: "k1" }])

    expect(createNotifications).toHaveBeenCalledWith([
      {
        to: "",
        channel: "feed",
        template: "admin-ui",
        trigger_type: "stock.low",
        idempotency_key: "k1",
      },
    ])
    expect(emit).toHaveBeenCalledWith({ name: FEED_ALERTS_CREATED, data: { ids: ["noti_1"] } })
  })

  it("passes one alert as one, and rings no push for a key written before", async () => {
    // Medusa returns nothing for an idempotency key it already holds
    const { container, createNotifications, emit } = containerWith(undefined)

    await createFeedAlerts(container, { trigger_type: "orders.new_order", idempotency_key: "k" })

    expect(createNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "feed", trigger_type: "orders.new_order" })
    )
    expect(emit).not.toHaveBeenCalled()
  })

  it("writes nothing for no alerts", async () => {
    const { container, createNotifications, emit } = containerWith([])

    await createFeedAlerts(container, [])

    expect(createNotifications).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })

  it("keeps the bell when the hand-off fails, and throws when the bell does", async () => {
    const failing = containerWith([{ id: "noti_1" }], jest.fn().mockRejectedValue(new Error("x")))
    await expect(createFeedAlerts(failing.container, { trigger_type: "t" })).resolves.toBe(
      undefined
    )

    const broken = {
      resolve: () => ({ createNotifications: jest.fn().mockRejectedValue(new Error("db")) }),
    }
    await expect(createFeedAlerts(broken, { trigger_type: "t" })).rejects.toThrow("db")
  })
})
