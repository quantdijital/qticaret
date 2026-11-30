import type { MedusaContainer } from "@medusajs/framework/types"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../../modules/marketing-automations"
import { MESSAGING_MODULE } from "../../../../modules/messaging"
import { eraseAutomationSends } from "../customer-data"

interface Row {
  id: string
  customer_id: string | null
  recipient_hash: string
}

function containerWith(rows: Row[]) {
  const matches = (row: Row, filters: Record<string, unknown>) =>
    "customer_id" in filters
      ? row.customer_id === filters["customer_id"]
      : (filters["recipient_hash"] as string[]).includes(row.recipient_hash)
  const automations = {
    listAutomationSends: jest.fn((filters: Record<string, unknown>) =>
      Promise.resolve(rows.filter((row) => matches(row, filters)).map((row) => ({ id: row.id })))
    ),
    deleteAutomationSends: jest.fn((ids: string[]) => {
      for (const id of ids) {
        rows.splice(
          rows.findIndex((row) => row.id === id),
          1
        )
      }
      return Promise.resolve()
    }),
  }
  const services: Record<string, unknown> = {
    [MARKETING_AUTOMATIONS_MODULE]: automations,
    [MESSAGING_MODULE]: {
      recipientOf: (_channel: string, address: string) =>
        address.includes("@") ? { hash: `h:${address.toLowerCase()}`, masked: "a***" } : null,
    },
  }
  return {
    container: { resolve: (key: string) => services[key] } as unknown as MedusaContainer,
    automations,
  }
}

describe("erasing what the automations sent a customer", () => {
  it("removes their account's rows and the rows keyed by an address of theirs", async () => {
    const rows: Row[] = [
      { id: "autosend_1", customer_id: "cus_1", recipient_hash: "h:ayse@example.com" },
      // A subscriber's welcome before the account: no customer id, only the address's hash
      { id: "autosend_2", customer_id: null, recipient_hash: "h:ayse@example.com" },
      { id: "autosend_3", customer_id: null, recipient_hash: "h:eski@example.com" },
      { id: "autosend_4", customer_id: "cus_2", recipient_hash: "h:baska@example.com" },
    ]
    const { container } = containerWith(rows)
    expect(
      await eraseAutomationSends(container, "cus_1", ["Ayse@example.com", "eski@example.com"])
    ).toBe(3)
    expect(rows.map((row) => row.id)).toEqual(["autosend_4"])
    // Run again, it removes nothing more
    expect(await eraseAutomationSends(container, "cus_1", ["ayse@example.com"])).toBe(0)
  })

  it("reads by account alone when there is no address", async () => {
    const rows: Row[] = [{ id: "autosend_1", customer_id: "cus_1", recipient_hash: "h:a@b.c" }]
    const { container, automations } = containerWith(rows)
    expect(await eraseAutomationSends(container, "cus_1", ["not-an-address"])).toBe(1)
    expect(automations.listAutomationSends).toHaveBeenCalledTimes(1)
  })
})
