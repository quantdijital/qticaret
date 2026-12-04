import type { ICustomerModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { erasedEmail } from "../../src/lib/compliance/retention"
import type { LegacyOrderFull } from "../../src/lib/migration/legacy-order"
import { legacyDetail, legacyFull } from "../../src/lib/migration/__tests__/legacy-order-fixture"
import { MIGRATION_MODULE } from "../../src/modules/migration"
import type MigrationModuleService from "../../src/modules/migration/service"
import { customerData } from "../../src/workflows/legal/customer-data"
import { eraseTraces } from "../../src/workflows/legal/erasure/traces"

jest.setTimeout(300 * 1000)

const LINES = [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 1, total: "1299.90" }]
const EMAIL = "ayse.arsiv@example.com"
// More than one default page (15) of rows: every one is exported and erased
const MANY = 20

/** KVKK (adr/0041 §6) for the old-order archive's long form (adr/0042 §4). */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const migration = () => getContainer().resolve<MigrationModuleService>(MIGRATION_MODULE)
    const customers = () => getContainer().resolve<ICustomerModuleService>(Modules.CUSTOMER)

    const order = (key: string, customerId: string | null, full: LegacyOrderFull | null) => ({
      source_key: key,
      number: key,
      placed_at: new Date("2025-06-01T09:00:00Z"),
      currency_code: "try",
      total: "1299.90",
      status: "completed",
      customer_id: customerId,
      email: EMAIL,
      lines: LINES,
      full,
    })

    /** Hers by account (MANY, long form), a guest's by her e-mail, a short one; another's by her e-mail. */
    const seed = async () => {
      const [ayse, other] = await customers().createCustomers([
        { email: EMAIL, first_name: "Ayşe" },
        { email: "baska@example.com", first_name: "Başka" },
      ])
      const full = legacyFull("2025-06-05T15:00:00Z")
      await migration().upsertLegacyOrders("wc", [
        ...Array.from({ length: MANY }, (_, n) => order(`w${String(n)}`, ayse?.id ?? "", full)),
        order("guest", null, full),
        { ...order("short", ayse?.id ?? "", null), status: "fulfilled" },
        // Bound to another customer though it carries her e-mail: theirs, not hers
        order("theirs", other?.id ?? "", full),
      ])
      return { id: ayse?.id ?? "", other: other?.id ?? "" }
    }

    const rowOf = async (key: string) =>
      (await migration().listLegacyOrders({ source: "wc", source_key: key }))[0]

    it("gives the customer's copy every row of hers, the long form, the notes sent to her only", async () => {
      const { id } = await seed()
      const copy = await customerData(getContainer(), id)
      const orders = copy.önceki_platform_siparişleri as unknown as Record<string, unknown>[]
      expect(orders.map((row) => row["number"]).sort()).toEqual(
        [...Array.from({ length: MANY }, (_, n) => `w${String(n)}`), "guest", "short"].sort()
      )
      const full = orders.find((row) => row["number"] === "w0")
      expect(full).toMatchObject({
        lines: LINES,
        status_code: "completed",
        source_status: "completed",
        payment_method: "Kredi kartı",
        shipping_method: "Aras Kargo",
        customer_note: "Kapıya bırakın lütfen",
        prices_include_tax: true,
        detail: {
          ...legacyDetail(),
          notes: legacyDetail().notes.filter((note) => note.customer),
        },
      })
      for (const field of ["subtotal", "discount_total", "shipping_total", "fee_total"]) {
        expect(full).toHaveProperty(field)
      }
      for (const field of ["tax_total", "refunded_total", "paid_at", "completed_at"]) {
        expect(full).toHaveProperty(field)
      }
      expect(JSON.stringify(orders)).not.toContain("Müşteri aradı")
      expect(orders.find((row) => row["number"] === "short")).toMatchObject({
        lines: LINES,
        detail: null,
      })
    })

    it("erases exactly the personal fields of every row of hers; another's row is left", async () => {
      const { id, other } = await seed()
      await eraseTraces(getContainer(), id, [EMAIL])

      const mine = await migration().listLegacyOrders(
        {
          source: "wc",
          source_key: [...Array.from({ length: MANY }, (_, n) => `w${String(n)}`), "guest"],
        },
        { take: null }
      )
      expect(mine).toHaveLength(MANY + 1)
      const detail = legacyDetail()
      for (const row of mine) {
        expect(row).toMatchObject({
          email: erasedEmail(id),
          customer_note: null,
          status_code: "completed",
          payment_method: "Kredi kartı",
          lines: { lines: LINES },
          detail: {
            v: 1,
            billing: null,
            shipping: null,
            lines: detail.lines.map((line) => ({ ...line, variant: null })),
            coupon_lines: [{ code: null, discount: "50.00" }],
            refunds: [{ at: "2025-06-10T10:00:00.000Z", total: "-50.00", reason: null }],
            notes: [],
            tracking: [],
            invoice: { number: "ESK2025000001", url: null, at: "2025-06-03T12:00:00.000Z" },
          },
        })
        expect(Number(String(row.total))).toBe(1299.9)
        expect(Number(row.refunded_total)).toBe(50)
        expect(row.erased_at).not.toBeNull()
      }
      expect(await rowOf("short")).toMatchObject({ email: erasedEmail(id), detail: null })
      // M1: the row bound to another customer keeps its data
      expect(await rowOf("theirs")).toMatchObject({
        customer_id: other,
        email: EMAIL,
        customer_note: "Kapıya bırakın lütfen",
        erased_at: null,
      })

      // The source changed it since: the erased row is still left as it is
      const done = await migration().upsertLegacyOrders("wc", [
        order("w0", id, legacyFull("2026-01-01T00:00:00Z")),
      ])
      expect(done).toEqual({ added: 0, updated: 0, refused: [] })
      expect(await rowOf("w0")).toMatchObject({ email: erasedEmail(id), customer_note: null })
    })
  },
})
