import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { AutomationSettings } from "../../../../modules/platform-settings/sections"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../../modules/marketing-automations"
import { MESSAGING_MODULE } from "../../../../modules/messaging"
import { SCAN, candidatesOf } from "../candidates"
import { REVIEW_SQL, WELCOME_SQL } from "../queries"

const NOW = new Date("2026-11-30T10:00:00Z")

const settings = {
  welcome_delay_hours: 1,
  welcome_promotion_id: null,
  review_request_days: 7,
} as Pick<
  AutomationSettings,
  "welcome_delay_hours" | "welcome_promotion_id" | "review_request_days"
> as AutomationSettings

function containerWith(rows: unknown[]) {
  const raw = jest.fn().mockResolvedValue({ rows })
  const services: Record<string, unknown> = {
    [ContainerRegistrationKeys.PG_CONNECTION]: { raw },
    [MARKETING_AUTOMATIONS_MODULE]: { claimedKeys: jest.fn().mockResolvedValue(new Set()) },
    [MESSAGING_MODULE]: { iysAddressOf: () => "abone@example.com" },
    [Modules.CUSTOMER]: { listCustomers: jest.fn().mockResolvedValue([]) },
  }
  return {
    container: { resolve: (key: string) => services[key] } as unknown as MedusaContainer,
    raw,
  }
}

describe("the automations' reads leave the reasons once tried out in SQL", () => {
  it.each([
    [
      "welcome",
      WELCOME_SQL,
      "s.subject_key = c.recipient_hash",
      "ORDER BY c.changed_at ASC, c.id ASC",
    ],
    ["review_request", REVIEW_SQL, "s.subject_key = o.id", "ORDER BY d.delivered_at ASC, d.id ASC"],
  ])("%s", (automation, sql, key, order) => {
    expect(sql).toContain("NOT EXISTS")
    expect(sql).toContain(`s.automation = '${automation}'`)
    expect(sql).toContain(key)
    expect(sql).toContain(order)
    expect(sql.trim().endsWith("LIMIT ?")).toBe(true)
  })

  it("reads the welcome's window and batch from SQL", async () => {
    const { container, raw } = containerWith([
      { id: "mcons_1", customer_id: null, recipient_hash: "h1", recipient_encrypted: "x" },
    ])
    const candidates = await candidatesOf(container, "welcome", settings, NOW)
    expect(candidates).toEqual([
      expect.objectContaining({
        subject_key: "h1",
        email: "abone@example.com",
        source_id: "mcons_1",
      }),
    ])
    expect(raw).toHaveBeenCalledWith(WELCOME_SQL, [expect.any(Date), expect.any(Date), SCAN])
  })

  it("reads delivered orders once each from SQL", async () => {
    const { container, raw } = containerWith([
      { id: "order_1", email: "ayse@example.com", customer_id: "cus_1" },
      { id: "order_2", email: null, customer_id: null },
    ])
    const candidates = await candidatesOf(container, "review_request", settings, NOW)
    expect(candidates.map((each) => each.subject_key)).toEqual(["order_1"])
    expect(raw).toHaveBeenCalledWith(REVIEW_SQL, [expect.any(Date), expect.any(Date), SCAN])
  })
})
