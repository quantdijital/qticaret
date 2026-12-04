import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type {
  AdminLegacyOrderListResponse,
  AdminLegacyOrderResponse,
  StoreLegacyOrderListResponse,
  StoreLegacyOrderResponse,
} from "../../src/lib/migration/legacy-order-view"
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
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(180 * 1000)

const LINES = [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 2, total: "2599.80" }]
// Never in any answer: the row's e-mail, its keys, its customer, its change and erasure times
const NEVER = ["email", "source_key", "customer_id", "source_modified_at", "erased_at"]

/** adr/0042 §4: a customer's and the panel's read of the old-order archive. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const migration = () => getContainer().resolve<MigrationModuleService>(MIGRATION_MODULE)
    let storefront: Storefront
    let ayse: TestCustomer
    let other: TestCustomer
    const ids: Record<string, string> = {}

    const order = (
      key: string,
      placed: string,
      customerId: string | null,
      full: LegacyOrderFull | null,
      email = ayse.email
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
      storefront = await createStorefront(getContainer())
      ayse = await registerCustomer(http, storefront)
      other = await registerCustomer(http, storefront)
      const full = legacyFull("2025-06-05T15:00:00Z")
      await migration().upsertLegacyOrders("woocommerce", [
        order("w-old", "2025-01-01T09:00:00Z", ayse.id, full),
        // Two at the same time: their order is by id, stable across pages
        order("w-same-a", "2025-06-01T09:00:00Z", ayse.id, full),
        order("w-same-b", "2025-06-01T09:00:00Z", ayse.id, full),
        // Erased here (KVKK): never in the store, marked in the panel
        {
          ...order("w-erased", "2025-07-01T09:00:00Z", ayse.id, erasedLegacyFull(full)),
          erased_at: new Date(),
        },
        // Her address, bound to nobody yet: hers only after the migration claim
        order("w-unbound", "2025-08-01T09:00:00Z", null, full),
        order("w-theirs", "2025-08-01T09:00:00Z", other.id, full, other.email),
      ])
      await migration().upsertLegacyOrders("shopify", [
        { ...order("#1001", "2024-03-01T10:00:00Z", ayse.id, null), status: "fulfilled" },
      ])
      const rows = await migration().listLegacyOrders({}, { select: ["id", "number"], take: null })
      for (const row of rows) {
        ids[row.number] = row.id
      }
    })

    const store = (url: string, who: TestCustomer | null = ayse) =>
      settle(http.get(url, { headers: who ? who.headers : storefront.headers }))

    it("lists the customer's own orders only, newest first, paged in a stable order", async () => {
      const all = await store("/store/customers/me/legacy-orders")
      const body = all.data as StoreLegacyOrderListResponse
      const first = (await store("/store/customers/me/legacy-orders?limit=2&offset=0"))
        .data as StoreLegacyOrderListResponse
      const second = (await store("/store/customers/me/legacy-orders?limit=2&offset=2"))
        .data as StoreLegacyOrderListResponse
      const sameOrder = [ids["w-same-a"] ?? "", ids["w-same-b"] ?? ""].sort().reverse()

      expect(all.status).toBe(200)
      expect(all.headers["cache-control"]).toBe("no-store")
      expect(body.count).toBe(4)
      expect(body.legacy_orders.map((row) => row.id)).toEqual([
        ...sameOrder,
        ids["w-old"],
        ids["#1001"],
      ])
      expect([...first.legacy_orders, ...second.legacy_orders].map((row) => row.id)).toEqual(
        body.legacy_orders.map((row) => row.id)
      )
      expect(first).toMatchObject({ count: 4, limit: 2, offset: 0 })
      expect(body.legacy_orders[0]).toMatchObject({ form: "full", total: "2599.80", item_count: 2 })
      for (const key of [...NEVER, "source", "erased"]) {
        expect(body.legacy_orders[0]).not.toHaveProperty(key)
      }
    })

    it("answers one 404 for another's, an unbound, an erased and an unknown order", async () => {
      const answers = await Promise.all(
        [ids["w-theirs"], ids["w-unbound"], ids["w-erased"], "lord_01UNKNOWN", "not-an-id"].map(
          (id) => store(`/store/customers/me/legacy-orders/${id ?? ""}`)
        )
      )
      const theirs = await store(
        `/store/customers/me/legacy-orders/${ids["w-theirs"] ?? ""}`,
        other
      )

      expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404])
      // The same body for all: nothing tells another's order from none. Every error body
      // carries its own `request_id` (error-handler.ts), so the bodies are compared without it
      const bodies = answers.map((answer) =>
        JSON.stringify({ ...(answer.data as Record<string, unknown>), request_id: undefined })
      )
      expect(new Set(bodies).size).toBe(1)
      expect(JSON.parse(bodies[0] ?? "{}")).toMatchObject({ message: "legacy_orders.unknown" })
      expect(theirs.status).toBe(200)
    })

    it("shows a long-form order without the shop's notes, and a short one in the same shape", async () => {
      const long = (await store(`/store/customers/me/legacy-orders/${ids["w-old"] ?? ""}`))
        .data as StoreLegacyOrderResponse
      const short = (await store(`/store/customers/me/legacy-orders/${ids["#1001"] ?? ""}`))
        .data as StoreLegacyOrderResponse

      expect(long.legacy_order).toMatchObject({
        form: "full",
        status_code: "completed",
        totals: { total: "2599.80", subtotal: "1083.25", prices_include_tax: true },
        payment_method: "Kredi kartı",
        billing: { first_name: "Ayşe" },
        tracking: [{ url: "https://kargotakip.araskargo.com.tr/?code=1234567890" }],
      })
      expect(long.legacy_order.notes.every((note) => note.customer)).toBe(true)
      expect(long.legacy_order.notes).toHaveLength(1)
      for (const key of [...NEVER, "source", "erased"]) {
        expect(long.legacy_order).not.toHaveProperty(key)
      }
      expect(Object.keys(short.legacy_order).sort()).toEqual(Object.keys(long.legacy_order).sort())
      expect(short.legacy_order).toMatchObject({
        form: "short",
        status_code: null,
        source_status: "fulfilled",
        billing: null,
        notes: [],
        lines: [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 2, total: "2599.80" }],
      })
    })

    it("refuses a stranger, a page too large and a query it does not take", async () => {
      const list = await store("/store/customers/me/legacy-orders", null)
      const one = await store(`/store/customers/me/legacy-orders/${ids["w-old"] ?? ""}`, null)
      const large = await store("/store/customers/me/legacy-orders?limit=51")
      const byEmail = await store(`/store/customers/me/legacy-orders?email=${ayse.email}`)

      expect([list.status, one.status]).toEqual([401, 401])
      expect([large.status, byEmail.status]).toEqual([400, 400])
    })

    it("shows the panel the erased order marked, the shop's notes and the source", async () => {
      const owner = (await createAdminUser(http, getContainer())).headers
      const admin = (url: string, headers = owner) => settle(http.get(url, { headers }))
      const base = `/admin/customers/${ayse.id}/legacy-orders`

      const list = (await admin(base)).data as AdminLegacyOrderListResponse
      const erased = (await admin(`${base}/${ids["w-erased"] ?? ""}`))
        .data as AdminLegacyOrderResponse
      const one = (await admin(`${base}/${ids["w-old"] ?? ""}`)).data as AdminLegacyOrderResponse
      const theirs = await admin(`${base}/${ids["w-theirs"] ?? ""}`)

      expect(list.count).toBe(5)
      expect(list.legacy_orders.map((row) => row.id)).not.toContain(ids["w-unbound"])
      expect(list.legacy_orders.find((row) => row.id === ids["w-erased"])).toMatchObject({
        erased: true,
        source: "woocommerce",
      })
      expect(list.legacy_orders.find((row) => row.id === ids["#1001"])).toMatchObject({
        erased: false,
        source: "shopify",
      })
      expect(erased.legacy_order).toMatchObject({ erased: true, billing: null, notes: [] })
      expect(one.legacy_order.notes.map((note) => note.customer)).toEqual([true, false])
      for (const key of NEVER) {
        expect(one.legacy_order).not.toHaveProperty(key)
      }
      expect(theirs.status).toBe(404)
    })

    it("records each panel read in the audit log, and keeps it out of caches (M1, L5)", async () => {
      const owner = (await createAdminUser(http, getContainer())).headers
      const base = `/admin/customers/${ayse.id}/legacy-orders`
      const list = await http.get(base, { headers: owner })
      const one = await http.get(`${base}/${ids["w-old"] ?? ""}`, { headers: owner })
      const { data } = await http.get<{ audit_entries: { action: string; request_id: string }[] }>(
        `/admin/audit-log?resource_id=${ayse.id}&kind=sensitive_read`,
        { headers: owner }
      )
      const actions = data.audit_entries.map((entry) => entry.action)

      // The audit layer names the action from the path, every id segment as `:id`
      // (registry.ts `describeRoute`); the record's resource is the customer (`params.id`),
      // which is how both entries were found above (`resource_id`)
      expect(actions).toEqual(
        expect.arrayContaining([
          "GET /admin/customers/:id/legacy-orders",
          "GET /admin/customers/:id/legacy-orders/:id",
        ])
      )
      expect(data.audit_entries.map((entry) => entry.request_id)).toEqual(
        expect.arrayContaining([list.headers["x-request-id"], one.headers["x-request-id"]])
      )
      expect([list.headers["cache-control"], one.headers["cache-control"]]).toEqual([
        "no-store",
        "no-store",
      ])
    })

    it("lets every staff role read it, and nobody without a role", async () => {
      const readonly = await createAdminUser(http, getContainer(), "readonly")
      const leaver = await createAdminUser(http, getContainer(), "admin")
      await getContainer()
        .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
        .removeRole(leaver.userId)
      const url = `/admin/customers/${ayse.id}/legacy-orders`

      const read = await settle(http.get(url, { headers: readonly.headers }))
      const none = await settle(http.get<{ message?: string }>(url, { headers: leaver.headers }))
      const anonymous = await settle(http.get(url))

      expect(read.status).toBe(200)
      expect(none.status).toBe(403)
      expect(none.data.message).toBe("staff.no_role")
      expect(anonymous.status).toBe(401)
    })
  },
})
