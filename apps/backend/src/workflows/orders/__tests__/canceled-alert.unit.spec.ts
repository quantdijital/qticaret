import { FEED_ALERTS_CREATED } from "../../../lib/notifications/feed-alerts"
import { alertCanceledOrder, canceledAlertKey } from "../canceled-alert"
import { alertRequestedReturn, requestedAlertKey } from "../../returns/requested-alert"

type Row = Record<string, unknown> & { data: Record<string, unknown> }

function containerFor(orders: Record<string, unknown>[]) {
  const written: Row[] = []
  const emitted: { name: string; data: unknown }[] = []
  const container = {
    resolve: (key: string) => {
      if (key === "query") {
        return { graph: () => Promise.resolve({ data: orders }) }
      }
      if (key === "event_bus") {
        return {
          emit: (event: { name: string; data: unknown }) => {
            emitted.push(event)
            return Promise.resolve()
          },
        }
      }
      return {
        createNotifications: (row: Row) => {
          written.push(row)
          return Promise.resolve({ id: `noti_${String(written.length)}` })
        },
      }
    },
  }
  return { container, written, emitted }
}

const ORDER = {
  id: "order_1",
  display_id: 1042,
  total: 1250,
  currency_code: "try",
  email: "ayse@example.com",
}

describe("alertCanceledOrder (adr/0094 §7)", () => {
  it("rings once per order, with its number and total only, and hands it to the push", async () => {
    const { container, written, emitted } = containerFor([ORDER])
    await expect(alertCanceledOrder(container, "order_1")).resolves.toBe(true)
    expect(written).toHaveLength(1)
    const row: Row = written[0] ?? { data: {} }
    expect(row).toMatchObject({
      channel: "feed",
      trigger_type: "orders.canceled",
      resource_id: "order_1",
      idempotency_key: canceledAlertKey("order_1"),
    })
    expect(canceledAlertKey("order_1")).toBe("order_canceled:order_1")
    expect(row.data).toMatchObject({ kind: "order_canceled", order_id: "order_1", number: "1042" })
    expect(String(row.data["total"])).toContain("1.250")
    expect(String(row.data["title"])).toContain("#1042")
    expect(JSON.stringify(row)).not.toContain("ayse")
    expect(emitted).toEqual([{ name: FEED_ALERTS_CREATED, data: { ids: ["noti_1"] } }])
  })

  it("writes nothing for an order it cannot find", async () => {
    const { container, written } = containerFor([])
    await expect(alertCanceledOrder(container, "order_x")).resolves.toBe(false)
    expect(written).toEqual([])
  })
})

describe("alertRequestedReturn (adr/0094 §7)", () => {
  it("rings once per request, with the order's number and never the shopper's words", async () => {
    const { container, written } = containerFor([ORDER])
    const event = { id: "retreq_1", order_id: "order_1", kind: "exchange" as const }
    await expect(alertRequestedReturn(container, event)).resolves.toBe(true)
    const row: Row = written[0] ?? { data: {} }
    expect(row).toMatchObject({
      channel: "feed",
      trigger_type: "returns.requested",
      resource_id: "retreq_1",
      idempotency_key: "return_requested:retreq_1",
    })
    expect(requestedAlertKey("retreq_1")).toBe("return_requested:retreq_1")
    expect(row.data).toMatchObject({
      kind: "return_requested",
      order_id: "order_1",
      return_request_id: "retreq_1",
      request_kind: "exchange",
      number: "1042",
    })
    expect(Object.keys(row.data).sort()).toEqual(
      [
        "description",
        "kind",
        "number",
        "order_id",
        "request_kind",
        "return_request_id",
        "title",
      ].sort()
    )
  })

  it("writes nothing for an order it cannot find", async () => {
    const { container, written } = containerFor([])
    const event = { id: "retreq_1", order_id: "order_x", kind: "return" as const }
    await expect(alertRequestedReturn(container, event)).resolves.toBe(false)
    expect(written).toEqual([])
  })
})
