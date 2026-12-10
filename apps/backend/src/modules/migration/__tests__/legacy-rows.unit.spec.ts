import { legacyFull } from "../../../lib/migration/__tests__/legacy-order-fixture"
import { upsertLegacyRows } from "../legacy-orders"
import type { Executor, LegacyWriter } from "../legacy-orders"
import type { LegacyOrderInput } from "../types"

const order = (key: string, changes: Partial<LegacyOrderInput> = {}): LegacyOrderInput => ({
  source_key: key,
  number: `#${key}`,
  placed_at: new Date("2025-06-01T09:00:00Z"),
  currency_code: "try",
  total: "1299.90",
  status: "completed",
  customer_id: null,
  email: "ayse@example.com",
  lines: [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 1, total: "1299.90" }],
  ...changes,
})

// Nothing kept yet: every key is new
const empty: Executor = { execute: () => Promise.resolve([]) }

const writerOf = () => {
  const created: Record<string, unknown>[] = []
  const writer: LegacyWriter = {
    create: (rows) => {
      created.push(...rows)
      return Promise.resolve()
    },
    update: () => Promise.resolve(),
  }
  return { writer, created }
}

/** adr/0042 §4: the archive's write, apart from the database (security review of PR #705). */
describe("upsertLegacyRows", () => {
  it("refuses a malformed order by itself and writes the rest", async () => {
    const { writer, created } = writerOf()
    const full = legacyFull("2025-06-05T15:00:00Z")
    const result = await upsertLegacyRows(empty, writer, "wc", [
      order("a", { full }),
      order("bad", { full: { ...full, subtotal: "on iki lira" } }),
      order("c"),
    ])
    expect(result).toEqual({
      added: 2,
      updated: 0,
      refused: [{ source_key: "bad", code: "migration.order_invalid" }],
    })
    expect(created.map((row) => row["source_key"])).toEqual(["a", "c"])
  })

  it("passes amounts on as exact text", async () => {
    const { writer, created } = writerOf()
    const full = legacyFull(null, { subtotal: "1234567890123.123456" })
    await upsertLegacyRows(empty, writer, "wc", [
      order("a", { full, total: "9999999999999.999999" }),
    ])
    expect(created[0]).toMatchObject({
      subtotal: "1234567890123.123456",
      total: "9999999999999.999999",
    })
  })

  it("turns a database error into a code, with none of the order's data", async () => {
    const writer: LegacyWriter = {
      create: () =>
        Promise.reject(
          new Error(
            'duplicate key value violates unique constraint; params: ayse@example.com, {"address_1":"Atatürk Cad. 12"}'
          )
        ),
      update: () => Promise.resolve(),
    }
    const failure = await upsertLegacyRows(empty, writer, "wc", [
      order("a", { full: legacyFull(null) }),
    ]).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(Error)
    const text = `${(failure as Error).message} ${JSON.stringify(failure)}`
    expect((failure as Error).message).toBe("migration.order_write_failed")
    expect(text).not.toContain("ayse@example.com")
    expect(text).not.toContain("Atatürk")
    expect((failure as Error).cause).toBeUndefined()
  })
})
