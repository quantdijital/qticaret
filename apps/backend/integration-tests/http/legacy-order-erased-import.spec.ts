import type { ICustomerModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { legacyFull } from "../../src/lib/migration/__tests__/legacy-order-fixture"
import type { SourceOrder } from "../../src/lib/migration/types"
import { MIGRATION_MODULE } from "../../src/modules/migration"
import type MigrationModuleService from "../../src/modules/migration/service"
import { eraseTraces } from "../../src/workflows/legal/erasure/traces"
import { ERASED_ORDER_EMAIL, migrateOrders } from "../../src/workflows/migration/orders"

jest.setTimeout(300 * 1000)

const sourceOrder = (key: string, email: string): SourceOrder => ({
  source_key: key,
  number: key,
  created_at: new Date("2025-06-01T09:00:00Z"),
  currency: "try",
  total: "1299.90",
  status: "completed",
  customer_email: email,
  lines: [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 1, total: "1299.90" }],
  full: legacyFull("2025-06-05T15:00:00Z"),
})

const noProgress = () => Promise.resolve()

/**
 * KVKK (security review of PR #705, H2): an old order never imported
 * before, sent from a person erased here (an account's or a guest's
 * e-mail), is written in erased form: the money record, none of their data.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const migration = () => getContainer().resolve<MigrationModuleService>(MIGRATION_MODULE)
    const customers = () => getContainer().resolve<ICustomerModuleService>(Modules.CUSTOMER)

    const expectErased = async (key: string) => {
      const [row] = await migration().listLegacyOrders({ source: "wc", source_key: key })
      expect(row).toMatchObject({
        customer_id: null,
        email: ERASED_ORDER_EMAIL,
        customer_note: null,
        payment_method: "Kredi kartı",
        detail: { billing: null, shipping: null, notes: [], tracking: [] },
      })
      expect(Number(row?.total)).toBe(1299.9)
      expect(row?.erased_at).not.toBeNull()
      expect(JSON.stringify(row)).not.toContain("Atatürk")
      expect(JSON.stringify(row)).not.toContain("@example.com")
    }

    it("writes a new order of an erased customer in erased form", async () => {
      const [ayse] = await customers().createCustomers([
        { email: "ayse.silindi@example.com", first_name: "Ayşe", has_account: true },
      ])
      await eraseTraces(getContainer(), ayse?.id ?? "", ["Ayse.Silindi@example.com "])

      const counts = await migrateOrders(
        getContainer(),
        "wc",
        [sourceOrder("new-1", "AYSE.silindi@example.com")],
        // Even if a run found an id for the address, the erasure wins
        new Map([["ayse.silindi@example.com", ayse?.id ?? ""]]),
        true,
        noProgress
      )
      expect(counts).toMatchObject({ read: 1, added: 1, erased: 1, problems: [] })
      await expectErased("new-1")
    })

    it("writes a new order of an erased guest in erased form, another's as it is", async () => {
      const [guest] = await customers().createCustomers([
        { email: "misafir.silindi@example.com", has_account: false },
      ])
      await eraseTraces(getContainer(), guest?.id ?? "", ["misafir.silindi@example.com"])

      const counts = await migrateOrders(
        getContainer(),
        "wc",
        [
          sourceOrder("guest-1", "misafir.silindi@example.com"),
          sourceOrder("other-1", "baska.misafir@example.com"),
        ],
        new Map(),
        true,
        noProgress
      )
      expect(counts).toMatchObject({ read: 2, added: 2, erased: 1 })
      await expectErased("guest-1")
      const [other] = await migration().listLegacyOrders({ source: "wc", source_key: "other-1" })
      expect(other).toMatchObject({
        email: "baska.misafir@example.com",
        customer_note: "Kapıya bırakın lütfen",
        erased_at: null,
      })
    })
  },
})
