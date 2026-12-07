import { LEGACY_SALES, LEGACY_SALE_WORDS, legacyWordKey } from "../../../lib/customers/totals"
import { legacyTotalsOf } from "../legacy-totals"
import type { Executor } from "../legacy-orders"

const recording = (answer: (params: unknown[]) => unknown[]) => {
  const calls: { sql: string; params: unknown[] }[] = []
  const executor: Executor = {
    execute: (sql, params) => {
      calls.push({ sql, params })
      return Promise.resolve(answer(params))
    },
  }
  return { executor, calls }
}

/** CU1, O4: a customer's old-platform sales, added up for the customer numbers. */
describe("legacyTotalsOf", () => {
  it("asks once for all the customers, grouped, and maps the rows", async () => {
    const last = new Date("2025-06-01T09:00:00Z")
    const { executor, calls } = recording(() => [
      { customer_id: "cus_1", orders: "2", spent: "1250.50", last_at: last },
    ])

    const totals = await legacyTotalsOf(executor, ["cus_1", "cus_2", "cus_1"])

    expect(calls).toHaveLength(1)
    expect(calls[0]?.sql).toMatch(/GROUP BY customer_id/)
    expect(calls[0]?.sql).toMatch(/erased_at IS NULL/)
    expect(calls[0]?.sql).toMatch(/deleted_at IS NULL/)
    expect(calls[0]?.sql).toMatch(/refunded_total/)
    // Rows erased before `erased_at` existed carry the erased e-mail
    expect(calls[0]?.sql).toContain("email NOT LIKE 'anonim-%@kvkk.invalid'")
    expect(calls[0]?.sql).toMatch(/status_code IN \(\?, \?\)/)
    expect(calls[0]?.sql).toContain("lower(translate(btrim(status), 'İIıÖÜÇŞĞ', 'iiiöüçşğ'))")
    expect(calls[0]?.params).toEqual([
      "cus_1",
      "cus_2",
      "try",
      "ödendi",
      "gönderildi",
      "tamamlandi",
      "processing",
      "completed",
    ])
    expect([...totals.entries()]).toEqual([
      ["cus_1", { orders: 2, spent: "1250.50", last_at: last }],
    ])
  })

  it("counts only paid and kept orders: an allowlist of statuses", () => {
    const counted = (code: string) => (LEGACY_SALES as readonly string[]).includes(code)

    expect(counted("processing")).toBe(true)
    expect(counted("completed")).toBe(true)
    for (const code of ["on_hold", "other", "pending_payment", "cancelled", "failed", "refunded"]) {
      expect(counted(code)).toBe(false)
    }
  })

  it("counts a short-form order only by a sale word, case aside", () => {
    const sales = new Set(LEGACY_SALE_WORDS.map(legacyWordKey))
    const counted = (word: string) => sales.has(legacyWordKey(word))

    for (const word of ["Ödendi", "ÖDENDİ", " ödendi ", "Gönderildi", "GÖNDERİLDİ"]) {
      expect(counted(word)).toBe(true)
    }
    for (const word of ["Tamamlandı", "TAMAMLANDI", "tamamlandi", "TAMAMLANDİ"]) {
      expect(counted(word)).toBe(true)
    }
    const notSales = [
      "Ödeme onaylandı",
      "Kısmen ödendi",
      "Kısmen iade edildi",
      "Ödeme bekleniyor",
      "İptal edildi",
      "Kargoda bekliyor",
      "",
    ]
    for (const word of notSales) {
      expect(counted(word)).toBe(false)
    }
  })

  it("asks for every customer's in one statement when no ids are given", async () => {
    const { executor, calls } = recording(() => [
      { customer_id: "cus_7", orders: 1, spent: null, last_at: null },
    ])

    const totals = await legacyTotalsOf(executor, null)

    expect(calls).toHaveLength(1)
    expect(calls[0]?.sql).toMatch(/customer_id IS NOT NULL/)
    expect(calls[0]?.params[0]).toBe("try")
    expect(totals.get("cus_7")).toEqual({ orders: 1, spent: "0", last_at: null })
  })

  it("asks in batches past 200 customers", async () => {
    const { executor, calls } = recording(() => [])
    const ids = Array.from({ length: 250 }, (_, index) => `cus_${String(index)}`)

    const totals = await legacyTotalsOf(executor, ids)

    expect(calls).toHaveLength(2)
    expect(totals.size).toBe(0)
  })
})
