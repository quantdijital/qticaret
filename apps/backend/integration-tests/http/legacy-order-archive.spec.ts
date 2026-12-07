import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type {
  AdminLegacyOrderArchiveResponse,
  AdminLegacyOrderIdsResponse,
  AdminLegacyOrderResponse,
} from "@qticaret/types/legacy-orders" with { "resolution-mode": "import" }
import type { LegacyOrderFull } from "../../src/lib/migration/legacy-order"
import { erasedLegacyFull } from "../../src/lib/migration/legacy-order-rules"
import { legacyFull } from "../../src/lib/migration/__tests__/legacy-order-fixture"
import { MIGRATION_MODULE } from "../../src/modules/migration"
import type MigrationModuleService from "../../src/modules/migration/service"
import { STAFF_ROLES_MODULE } from "../../src/modules/staff-roles"
import type StaffRolesModuleService from "../../src/modules/staff-roles/service"
import { createAdminUser } from "../helpers/admin"
import { registerCustomer } from "../helpers/customer"
import type { TestCustomer } from "../helpers/customer"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"

jest.setTimeout(180 * 1000)

const LINES = [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 2, total: "2599.80" }]
// Never in any answer: the row's e-mail, its keys, its change and erasure times
const NEVER = ["email", "source_key", "customer_id", "source_modified_at", "erased_at"]

/** adr/0042 §4: the panel's whole archive (Siparişler > Önceki platform). */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const migration = () => getContainer().resolve<MigrationModuleService>(MIGRATION_MODULE)
    let ayse: TestCustomer
    let other: TestCustomer
    let owner: Record<string, string>
    const ids: Record<string, string> = {}

    const order = (
      key: string,
      placed: string,
      customerId: string | null,
      full: LegacyOrderFull | null,
      email: string
    ) => ({
      source_key: key,
      number: key,
      placed_at: new Date(placed),
      currency_code: "try",
      total: "2599.80",
      status: "completed",
      customer_id: customerId,
      email,
      lines: LINES,
      full,
    })

    beforeEach(async () => {
      const storefront = await createStorefront(getContainer())
      ayse = await registerCustomer(http, storefront)
      other = await registerCustomer(http, storefront)
      owner = (await createAdminUser(http, getContainer())).headers
      const full = legacyFull("2025-06-05T15:00:00Z")
      await migration().upsertLegacyOrders("woocommerce", [
        order("w-1001", "2025-01-01T09:00:00Z", ayse.id, full, ayse.email),
        order("w-1002", "2025-06-01T09:00:00Z", other.id, full, other.email),
        // A guest's: bound to nobody, named by its billing ("Ayşe Kaya" in the fixture)
        order("w-1003", "2025-07-01T09:00:00Z", null, full, "misafir@example.com"),
        // Erased here (KVKK): listed, naming nobody, found by its number only
        {
          ...order("w-1004", "2025-08-01T09:00:00Z", ayse.id, erasedLegacyFull(full), ayse.email),
          erased_at: new Date(),
        },
      ])
      await migration().upsertLegacyOrders("shopify", [
        order("#2001", "2024-03-01T10:00:00Z", other.id, null, other.email),
      ])
      const rows = await migration().listLegacyOrders({}, { select: ["id", "number"], take: null })
      for (const row of rows) {
        ids[row.number] = row.id
      }
    })

    const read = <T>(url: string, headers = owner) => settle(http.get<T>(url, { headers }))

    it("lists every customer's and the guests' orders, newest first, paged", async () => {
      const all = await read<AdminLegacyOrderArchiveResponse>("/admin/legacy-orders")
      const first = await read<AdminLegacyOrderArchiveResponse>("/admin/legacy-orders?limit=2")
      const rest = await read<AdminLegacyOrderArchiveResponse>(
        "/admin/legacy-orders?limit=2&offset=2"
      )

      expect(all.status).toBe(200)
      expect(all.headers["cache-control"]).toBe("no-store")
      expect(all.data.count).toBe(5)
      expect(all.data.legacy_orders.map((row) => row.number)).toEqual([
        "w-1004",
        "w-1003",
        "w-1002",
        "w-1001",
        "#2001",
      ])
      expect(
        [...first.data.legacy_orders, ...rest.data.legacy_orders].map((row) => row.id)
      ).toEqual(all.data.legacy_orders.slice(0, 4).map((row) => row.id))
      const byNumber = new Map(all.data.legacy_orders.map((row) => [row.number, row]))
      expect(byNumber.get("w-1001")?.customer).toMatchObject({ id: ayse.id, email: ayse.email })
      expect(byNumber.get("w-1003")?.customer).toEqual({ id: null, name: "Ayşe Kaya", email: null })
      expect(byNumber.get("w-1004")).toMatchObject({
        erased: true,
        customer: { id: ayse.id, name: null, email: null },
      })
      for (const row of all.data.legacy_orders) {
        for (const key of NEVER) {
          expect(row).not.toHaveProperty(key)
        }
      }
    })

    it("finds by number, by a customer's e-mail, by a guest's billing name, by status", async () => {
      const numbers = async (query: string) =>
        (
          await read<AdminLegacyOrderArchiveResponse>(`/admin/legacy-orders?${query}`)
        ).data.legacy_orders.map((row) => row.number)

      expect(await numbers("q=w-1002")).toEqual(["w-1002"])
      // Hers, not the erased one that was hers too
      expect(await numbers(`q=${encodeURIComponent(ayse.email)}`)).toEqual(["w-1001"])
      expect(await numbers("q=misafir%40example.com")).toEqual(["w-1003"])
      expect(await numbers("q=Kaya")).toEqual(["w-1003", "w-1002", "w-1001"])
      expect(await numbers("q=w-1004")).toEqual(["w-1004"])
      // "w%": the wildcard taken as itself (one character alone is refused, below)
      expect(await numbers("q=w%25")).toEqual([])
      // The short-form one has no fixed status; the erased one is found by its number
      expect(await numbers("status=completed&q=w-")).toEqual([
        "w-1004",
        "w-1003",
        "w-1002",
        "w-1001",
      ])
      expect((await read("/admin/legacy-orders?status=shipped")).status).toBe(400)
      // One character would match nearly every row: refused (security review L1)
      expect((await read("/admin/legacy-orders?q=a")).status).toBe(400)
    })

    it("answers the ids alone without a record, and audits the full read", async () => {
      const ids = await read<AdminLegacyOrderIdsResponse>(
        "/admin/legacy-orders?fields=id&limit=1&q=Kaya"
      )
      const full = await read("/admin/legacy-orders?q=Kaya")
      const { data } = await http.get<{ audit_entries: { action: string; request_id: string }[] }>(
        "/admin/audit-log?kind=sensitive_read&resource_type=legacy_order",
        { headers: owner }
      )

      // The search is not applied to the ids-only read: nothing found by a name goes unrecorded
      expect(ids.data).toEqual({
        legacy_orders: [{ id: ids.data.legacy_orders[0]?.id }],
        count: 5,
        limit: 1,
        offset: 0,
      })
      const requests = data.audit_entries.map((entry) => entry.request_id)
      expect(requests).toContain(full.headers["x-request-id"])
      expect(requests).not.toContain(ids.headers["x-request-id"])
    })

    it("records one order's read against its customer, a guest's against the order", async () => {
      const hers = await read(`/admin/legacy-orders/${ids["w-1001"] ?? ""}`)
      const guest = await read(`/admin/legacy-orders/${ids["w-1003"] ?? ""}`)
      interface Entries {
        audit_entries: { request_id: string; changes: Record<string, unknown> | null }[]
      }
      // A KVKK "who saw my data" lookup asks by the customer (security review INFO-1)
      const byCustomer = await http.get<Entries>(
        `/admin/audit-log?kind=sensitive_read&resource_type=customer&resource_id=${ayse.id}`,
        { headers: owner }
      )
      const byOrder = await http.get<Entries>(
        `/admin/audit-log?kind=sensitive_read&resource_type=legacy_order&resource_id=${ids["w-1003"] ?? ""}`,
        { headers: owner }
      )

      const herEntry = byCustomer.data.audit_entries.find(
        (entry) => entry.request_id === hers.headers["x-request-id"]
      )
      expect(herEntry?.changes).toMatchObject({ legacy_order_id: ids["w-1001"] })
      expect(byOrder.data.audit_entries.map((entry) => entry.request_id)).toContain(
        guest.headers["x-request-id"]
      )
    })

    it("opens one order by its id alone, a guest's and an erased one's too", async () => {
      const guest = await read<AdminLegacyOrderResponse>(
        `/admin/legacy-orders/${ids["w-1003"] ?? ""}`
      )
      const erased = await read<AdminLegacyOrderResponse>(
        `/admin/legacy-orders/${ids["w-1004"] ?? ""}`
      )
      const unknown = await read("/admin/legacy-orders/lord_01UNKNOWN")
      const notAnId = await read(`/admin/legacy-orders/${ayse.id}`)

      expect(guest.status).toBe(200)
      expect(guest.data.legacy_order).toMatchObject({
        form: "full",
        billing: { first_name: "Ayşe" },
      })
      expect(guest.data.legacy_order.notes.map((note) => note.customer)).toEqual([true, false])
      expect(erased.data.legacy_order).toMatchObject({ erased: true, billing: null, notes: [] })
      for (const key of NEVER) {
        expect(guest.data.legacy_order).not.toHaveProperty(key)
      }
      expect([unknown.status, notAnId.status]).toEqual([404, 404])
    })

    it("lets every staff role read it, and nobody without a role", async () => {
      const readonly = await createAdminUser(http, getContainer(), "readonly")
      const leaver = await createAdminUser(http, getContainer(), "admin")
      await getContainer()
        .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
        .removeRole(leaver.userId)
      const one = `/admin/legacy-orders/${ids["w-1001"] ?? ""}`

      const answers = await Promise.all([
        read("/admin/legacy-orders", readonly.headers),
        read<{ message?: string }>("/admin/legacy-orders", leaver.headers),
        read<{ message?: string }>(one, leaver.headers),
        settle(http.get("/admin/legacy-orders")),
      ])

      expect(answers.map((answer) => answer.status)).toEqual([200, 403, 403, 401])
      expect(answers[1].data.message).toBe("staff.no_role")
    })
  },
})
