import type { ICustomerModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { erasedEmail } from "../../src/lib/compliance/retention"
import { legacyDetail, legacyFull } from "../../src/lib/migration/__tests__/legacy-order-fixture"
import { MIGRATION_MODULE } from "../../src/modules/migration"
import type MigrationModuleService from "../../src/modules/migration/service"
import { customerData } from "../../src/workflows/legal/customer-data"
import { eraseTraces } from "../../src/workflows/legal/erasure/traces"

jest.setTimeout(300 * 1000)

const LINES = [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 1, total: "1299.90" }]

/** KVKK (adr/0041 §6) for the old-order archive's long form (adr/0042 §4). */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const migration = () => getContainer().resolve<MigrationModuleService>(MIGRATION_MODULE)

    const seed = async () => {
      const customers = getContainer().resolve<ICustomerModuleService>(Modules.CUSTOMER)
      const customer = await customers.createCustomers({
        email: "ayse.arsiv@example.com",
        first_name: "Ayşe",
      })
      await migration().upsertLegacyOrders("wc", [
        {
          source_key: "w1",
          number: "1001",
          placed_at: new Date("2025-06-01T09:00:00Z"),
          currency_code: "try",
          total: "1299.90",
          status: "completed",
          customer_id: customer.id,
          email: "ayse.arsiv@example.com",
          lines: LINES,
          full: legacyFull("2025-06-05T15:00:00Z"),
        },
        // A short-form row (Shopify, a file) beside it
        {
          source_key: "w2",
          number: "1002",
          placed_at: new Date("2025-05-01T09:00:00Z"),
          currency_code: "try",
          total: "100",
          status: "fulfilled",
          customer_id: customer.id,
          email: "ayse.arsiv@example.com",
          lines: LINES,
        },
      ])
      return customer.id
    }

    it("gives the customer's copy the long form's fields", async () => {
      const id = await seed()
      const copy = await customerData(getContainer(), id)
      const orders = copy.önceki_platform_siparişleri as Record<string, unknown>[]
      const full = orders.find((row) => row["number"] === "1001")
      expect(full).toMatchObject({
        lines: LINES,
        status_code: "completed",
        source_status: "completed",
        payment_method: "Kredi kartı",
        shipping_method: "Aras Kargo",
        customer_note: "Kapıya bırakın lütfen",
        prices_include_tax: true,
        detail: legacyDetail(),
      })
      for (const field of ["subtotal", "discount_total", "shipping_total", "fee_total"]) {
        expect(full).toHaveProperty(field)
      }
      for (const field of ["tax_total", "refunded_total", "paid_at", "completed_at"]) {
        expect(full).toHaveProperty(field)
      }
      expect(orders.find((row) => row["number"] === "1002")).toMatchObject({
        lines: LINES,
        detail: null,
      })
    })

    it("erases exactly the personal fields; amounts and lines stay, and a run cannot refill them", async () => {
      const id = await seed()
      await eraseTraces(getContainer(), id, ["ayse.arsiv@example.com"])

      const [row] = await migration().listLegacyOrders({ source: "wc", source_key: "w1" })
      const detail = legacyDetail()
      expect(row).toMatchObject({
        email: erasedEmail(id),
        customer_note: null,
        status_code: "completed",
        payment_method: "Kredi kartı",
        lines: { lines: LINES },
        detail: { ...detail, billing: null, shipping: null, notes: [], tracking: [] },
      })
      expect(Number(row?.total)).toBe(1299.9)
      expect(Number(row?.refunded_total)).toBe(50)
      expect(row?.erased_at).not.toBeNull()
      const [short] = await migration().listLegacyOrders({ source: "wc", source_key: "w2" })
      expect(short).toMatchObject({ email: erasedEmail(id), detail: null })

      // The source changed it since: the erased row is still left as it is
      const done = await migration().upsertLegacyOrders("wc", [
        {
          source_key: "w1",
          number: "1001",
          placed_at: new Date("2025-06-01T09:00:00Z"),
          currency_code: "try",
          total: "1299.90",
          status: "completed",
          customer_id: id,
          email: "ayse.arsiv@example.com",
          lines: LINES,
          full: legacyFull("2026-01-01T00:00:00Z"),
        },
      ])
      expect(done).toEqual({ added: 0, updated: 0 })
      const [after] = await migration().listLegacyOrders({ source: "wc", source_key: "w1" })
      expect(after).toMatchObject({ email: erasedEmail(id), customer_note: null })
      expect(after?.detail).toMatchObject({ billing: null, notes: [] })
    })
  },
})
