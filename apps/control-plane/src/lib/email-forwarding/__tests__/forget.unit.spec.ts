import { forgetForwarding } from "../forget"
import type { ForwardingRecords } from "../forget"

/** PR #582 security review O-3: a shop deleted for good leaves no forwarding record. */

type Table = "settings" | "targets" | "routes" | "messages" | "counters"

function memory() {
  const rows: Record<Table, { id: string; tenant_id: string }[]> = {
    settings: [
      { id: "emfwd_a", tenant_id: "ten_a" },
      { id: "emfwd_b", tenant_id: "ten_b" },
    ],
    targets: [
      { id: "emfwt_a1", tenant_id: "ten_a" },
      { id: "emfwt_a2", tenant_id: "ten_a" },
      { id: "emfwt_b", tenant_id: "ten_b" },
    ],
    routes: [{ id: "emfwr_a", tenant_id: "ten_a" }],
    messages: [{ id: "emfwm_a", tenant_id: "ten_a" }],
    counters: [
      { id: "emfwc_a", tenant_id: "ten_a" },
      { id: "emfwc_b", tenant_id: "ten_b" },
    ],
  }
  const list = (table: Table) => (filter: { tenant_id: string }) =>
    Promise.resolve(rows[table].filter((row) => row.tenant_id === filter.tenant_id))
  const drop = (table: Table) => (ids: string[]) => {
    rows[table] = rows[table].filter((row) => !ids.includes(row.id))
    return Promise.resolve()
  }
  const records = {
    listEmailForwardings: list("settings"),
    listEmailForwardTargets: list("targets"),
    listEmailForwardRoutes: list("routes"),
    listEmailForwardMessages: list("messages"),
    listEmailForwardCounters: list("counters"),
    deleteEmailForwardings: drop("settings"),
    deleteEmailForwardTargets: drop("targets"),
    deleteEmailForwardRoutes: drop("routes"),
    deleteEmailForwardMessages: drop("messages"),
    deleteEmailForwardCounters: drop("counters"),
  } as unknown as ForwardingRecords
  return { rows, records }
}

describe("forgetForwarding (review O-3)", () => {
  it("deletes every forwarding record of the shop and none of another's", async () => {
    const m = memory()
    await forgetForwarding(m.records, "ten_a")
    for (const table of Object.values(m.rows)) {
      expect(table.some((row) => row.tenant_id === "ten_a")).toBe(false)
    }
    expect(m.rows.settings.map((row) => row.id)).toEqual(["emfwd_b"])
    expect(m.rows.targets.map((row) => row.id)).toEqual(["emfwt_b"])
    expect(m.rows.counters.map((row) => row.id)).toEqual(["emfwc_b"])
  })

  it("again finds nothing to do", async () => {
    const m = memory()
    await forgetForwarding(m.records, "ten_a")
    await expect(forgetForwarding(m.records, "ten_a")).resolves.toBeUndefined()
    expect(m.rows.settings).toHaveLength(1)
  })
})
