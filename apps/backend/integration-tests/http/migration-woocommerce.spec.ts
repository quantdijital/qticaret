import type { ICustomerModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { WOOCOMMERCE_STORE, startFakeWooCommerce, wooCustomer, wooOrder } from "@qticaret/testing"
import type { FakeWooCommerce } from "@qticaret/testing"
import { erasedEmailKeyOf } from "../../src/lib/migration/erased"
import { MIGRATION_MODULE } from "../../src/modules/migration"
import type MigrationModuleService from "../../src/modules/migration/service"
import { ERASED_ORDER_EMAIL } from "../../src/workflows/migration/orders"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { sheetClient } from "../helpers/sheets"
import type { SheetJob } from "../helpers/sheets"

jest.setTimeout(600 * 1000)

type Counts = Record<string, Record<string, number>>
interface Summary {
  counts: Counts
  kinds: string[]
  problems: { kind: string; key: string; count: number; samples: string[] }[]
  woocommerce: {
    not_moved: Record<string, number>
    guests: number
    orders_after: string | null
    since: string | null
    paused: { code: string; message: string } | null
  }
}

const key = {
  consumerKey: `ck_${"7d3a9c1e5b".repeat(4)}`,
  consumerSecret: `cs_${"2f8e6a4c0d".repeat(4)}`,
}
const SOURCE = "woocommerce:bicakatolyesi.com.tr"

/** adr/0042: a WooCommerce site's customers, guests and old orders moved through its read-only key. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let site: FakeWooCommerce
    let owner: Awaited<ReturnType<typeof createAdminUser>>
    const { settled } = sheetClient(http, getContainer, () => owner.headers)
    const migration = () => getContainer().resolve<MigrationModuleService>(MIGRATION_MODULE)
    const customers = () => getContainer().resolve<ICustomerModuleService>(Modules.CUSTOMER)

    const connect = () =>
      settle(
        http.post<{ message?: string }>(
          "/admin/integrations/credentials/woocommerce",
          {
            settings: { site_url: "https://bicakatolyesi.com.tr" },
            secrets: { consumer_key: key.consumerKey, consumer_secret: key.consumerSecret },
          },
          { headers: owner.headers }
        )
      )
    const start = (body: Record<string, unknown>, headers = owner.headers) =>
      settle(
        http.post<{ async_job: SheetJob; message?: string }>(
          "/admin/migrations/woocommerce",
          body,
          {
            headers,
          }
        )
      )
    const run = async (body: Record<string, unknown>) => {
      const queued = await start(body)
      expect(queued.status).toBe(202)
      return settled(queued.data.async_job.id)
    }
    const summaryOf = (job: SheetJob) => job.result_summary as unknown as Summary
    const ordersOf = () => (site.data.lists["orders"] ??= [])
    const archive = () => migration().listLegacyOrders({ source: SOURCE }, { take: null })

    beforeAll(async () => {
      site = await startFakeWooCommerce(key)
      process.env["WOOCOMMERCE_BASE_URL"] = site.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "WOOCOMMERCE_BASE_URL")
      await site.close()
    })

    beforeEach(async () => {
      owner = await createAdminUser(http, getContainer())
      // The server reads the same object: its parts are replaced, never the object
      site.data.lists = structuredClone(WOOCOMMERCE_STORE.lists)
      site.data.currency = "TRY"
      site.calls.length = 0
      site.refuseWhen(null)
    })

    it("asks for the connection, then checks without writing anything", async () => {
      const unconnected = await start({ mode: "check" })
      expect(unconnected.status).toBe(400)
      expect(unconnected.data.message).toBe("migration.woocommerce_not_connected")
      // Nothing in the request names a site; an unknown field is refused
      expect((await start({ mode: "check", site_url: "https://baska.com" })).status).toBe(400)
      // Applying asks the owner to prove themselves again
      expect((await start({ mode: "apply" }, owner.plain)).status).toBe(428)
      expect((await connect()).status).toBe(200)

      const checked = await run({ mode: "check" })
      expect(checked.status).toBe("succeeded")
      const summary = summaryOf(checked)
      expect(summary.kinds).toEqual(["customer", "order"])
      expect(summary.counts).toMatchObject({
        customer: { read: 4, created: 4 },
        order: { read: 3, created: 3 },
        product: { read: 0 },
      })
      expect(summary.woocommerce.not_moved).toMatchObject({
        staff_accounts: 1,
        foreign_addresses: 1,
        coupons: 2,
        unknown_meta_orders: 1,
      })
      expect(await archive()).toHaveLength(0)
      expect(await customers().listCustomers({}, { take: null })).toHaveLength(0)
      // A dry run reads no order's notes and keeps no cursor
      expect(site.calls.some((call) => call.path.endsWith("/notes"))).toBe(false)
      const [checkRun] = await migration().listMigrationRuns({ mode: "check" }, { take: 1 })
      expect(checkRun?.counts["_cursor"]).toBeUndefined()
    })

    it("moves customers, guests and whole orders, then only what changed", async () => {
      expect((await connect()).status).toBe(200)
      const first = await run({ mode: "apply" })
      expect(first.status).toBe("succeeded")
      expect(summaryOf(first).counts).toMatchObject({
        customer: { read: 4, created: 4 },
        order: { read: 3, created: 3, updated: 0 },
      })
      expect(summaryOf(first).woocommerce).toMatchObject({ guests: 1, paused: null })

      const people = await customers().listCustomers({}, { take: null })
      expect(people.map((person) => person.email).sort()).toHaveLength(4)
      expect(people.some((person) => person.email === "magaza@bicakatolyesi.com.tr")).toBe(false)
      const first1 = people.find((person) => person.email.endsWith("1@example.com"))
      expect(first1?.metadata).toMatchObject({ member_since: "2024-01-02T09:30:00.000Z" })
      expect(first1?.has_account).toBe(false)

      const rows = await archive()
      const gift = rows.find((row) => row.source_key === "1002")
      expect(gift).toMatchObject({ status_code: "refunded", payment_method: "Kredi / Banka Kartı" })
      const detail = gift?.detail as { notes: unknown[]; refunds: unknown[]; tracking: unknown[] }
      expect(detail.notes).toHaveLength(3)
      expect(detail.refunds).toEqual([
        { at: "2024-03-05T09:30:00.000Z", total: "574.95", reason: "Kutusu hasarlı geldi" },
      ])
      expect(detail.tracking).toHaveLength(1)
      // Each order to the customer its account became; the guest's to the guest made
      const guestItem = (
        await migration().listMigrationItems({ source: SOURCE, kind: "customer" }, { take: null })
      ).find((item) => item.source_key.startsWith("guest:"))
      expect(rows.find((row) => row.source_key === "1003")?.customer_id).toBe(guestItem?.target_id)
      expect(rows.find((row) => row.source_key === "1001")?.customer_id).toBe(first1?.id)
      // Nothing of the buyer's visit, the order key or the payment token is kept
      const written = JSON.stringify(rows)
      for (const secret of ["88.230.", "Mozilla/5.0", "wc_order_", "c2VjcmV0", "PTR918"]) {
        expect(written).not.toContain(secret)
      }

      // The site changes one order; the next run reads only what changed (less a day)
      const orders = ordersOf()
      orders[0] = { ...orders[0], status: "refunded", date_modified_gmt: "2026-11-20T08:00:00" }
      site.calls.length = 0
      const second = await run({ mode: "apply" })
      expect(summaryOf(second).counts).toMatchObject({
        customer: { created: 0, found: 4 },
        order: { created: 0, updated: 1 },
      })
      const query = site.calls.find((call) => call.path.endsWith("/orders"))?.query
      expect(query?.["modified_after"]).toBe("2024-03-08T09:30:00")
      expect(summaryOf(second).woocommerce.orders_after).toBe("2024-03-08T09:30:00.000Z")
      expect((await archive()).find((row) => row.source_key === "1001")?.status_code).toBe(
        "refunded"
      )
      expect(await archive()).toHaveLength(3)
    })

    it("writes an erased person's order in erased form and makes no guest of them", async () => {
      expect((await connect()).status).toBe(200)
      const erased = wooOrder(7, 0)
      const email = (erased["billing"] as { email: string }).email
      ordersOf().push(erased)
      await migration().rememberErased([erasedEmailKeyOf(email)])
      expect((await run({ mode: "apply" })).status).toBe("succeeded")
      const row = (await archive()).find((each) => each.source_key === "1007")
      expect(row).toMatchObject({ email: ERASED_ORDER_EMAIL, customer_id: null })
      expect(row?.erased_at).not.toBeNull()
      expect(JSON.stringify(row)).not.toContain(email)
      expect(await customers().listCustomers({ email }, { take: null })).toHaveLength(0)
    })

    it("pauses when the site turns it away and continues without doubles", async () => {
      expect((await connect()).status).toBe(200)
      const orders = ordersOf()
      for (let n = 4; n <= 150; n += 1) {
        orders.push(wooOrder(n, (n % 3) + 1))
      }
      site.refuseWhen((call) => call.path.endsWith("/orders") && call.query["page"] === "2")
      const paused = await run({ mode: "apply" })
      expect(paused.status).toBe("succeeded")
      expect(summaryOf(paused).woocommerce.paused?.code).toBe("woocommerce.site_busy")
      expect(summaryOf(paused).counts["order"]).toMatchObject({ created: 100 })
      const [stopped] = await migration().listMigrationRuns(
        { mode: "apply" },
        { order: { created_at: "DESC" }, take: 1 }
      )
      expect(stopped).toMatchObject({ status: "done", error_code: "paused" })

      site.refuseWhen(null)
      const restarted = await settle(
        http.post<{ async_job: SheetJob }>(
          `/admin/migrations/${stopped?.id ?? ""}/restart`,
          {},
          { headers: owner.headers }
        )
      )
      expect(restarted.status).toBe(202)
      const again = await settled(restarted.data.async_job.id)
      expect(summaryOf(again).woocommerce.paused).toBeNull()
      expect(summaryOf(again).counts["order"]).toMatchObject({ created: 50 })
      expect(
        site.calls.some((call) => call.path.endsWith("/orders") && call.query["page"] === "2")
      ).toBe(true)
      expect(await archive()).toHaveLength(150)
    })

    it("refuses a shop in another currency, and counts a bent order without stopping", async () => {
      expect((await connect()).status).toBe(200)
      site.data.currency = "USD"
      const refused = await run({ mode: "check" })
      expect(refused.status).toBe("failed")
      expect(site.calls.at(-1)?.path).toBe("/wp-json/wc/v3/data/currencies/current")

      site.data.currency = "TRY"
      ordersOf().push({
        id: 1009,
        status: "completed",
        date_created_gmt: "2024-04-01T10:00:00",
        date_modified_gmt: "2024-04-01T10:00:00",
        total: "elli lira",
        currency: "TRY",
      })
      const counted = await run({ mode: "apply" })
      expect(counted.status).toBe("succeeded")
      expect(summaryOf(counted).problems).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "order", key: "migration.order_invalid", count: 1 }),
        ])
      )
      expect(summaryOf(counted).woocommerce.not_moved["refused_orders"]).toBe(1)
      expect(await archive()).toHaveLength(3)
    })

    // Security review of PR #710, H1: erased by e-mail (a live customer, another source) stays erased
    it("never brings back a person erased here who is still on the site's customer list", async () => {
      expect((await connect()).status).toBe(200)
      const email = String(wooCustomer(1)["email"])
      const [live] = await customers().createCustomers([{ email, first_name: "Ayşe" }])
      // Erased as a live customer: only their e-mail's digest is left
      await customers().deleteCustomers([live?.id ?? ""])
      await migration().rememberErased([erasedEmailKeyOf(email)])

      const moved = await run({ mode: "apply" })
      expect(moved.status).toBe("succeeded")
      expect(await customers().listCustomers({ email }, { take: null })).toHaveLength(0)
      expect(summaryOf(moved).problems).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "customer", key: "migration.customer_erased", count: 1 }),
        ])
      )
      const items = await migration().listMigrationItems(
        { source: SOURCE, kind: "customer" },
        { take: null }
      )
      expect(items.some((item) => item.source_key === "1")).toBe(false)
      expect(items.filter((item) => item.error_code === "migration.customer_erased")).toHaveLength(
        1
      )
      // Never invited: two accounts left of three
      expect(await migration().queueInvites()).toBe(2)
      const row = (await archive()).find((each) => each.source_key === "1001")
      expect(row).toMatchObject({ email: ERASED_ORDER_EMAIL, customer_id: null })
      expect(JSON.stringify(row)).not.toContain(email)
    })

    // M1: a record the database or the panel must not take is a problem row, never the batch's end
    it("cleans control and bidi characters, and refuses an e-mail holding one", async () => {
      expect((await connect()).status).toBe(200)
      const list = (site.data.lists["customers"] ??= [])
      const dirty = wooCustomer(5)
      const billing = dirty["billing"] as Record<string, string>
      list.push(
        {
          ...dirty,
          first_name: "Ay\u0000şe",
          last_name: "\u202EzamlıY",
          billing: {
            ...billing,
            address_1: "Cumhuriyet\u0000 Cad. \u202ENo: 4",
            company: "A\u2066B",
          },
        },
        { ...wooCustomer(6), email: "ali\u202E@example.com" },
        { ...wooCustomer(8), email: "veli\u0000@example.com" }
      )
      const moved = await run({ mode: "apply" })
      expect(moved.status).toBe("succeeded")
      const [clean] = await customers().listCustomers(
        { email: String(dirty["email"]) },
        { relations: ["addresses"], take: null }
      )
      expect(clean).toMatchObject({ first_name: "Ayşe", last_name: "zamlıY" })
      expect(clean?.addresses.map((address) => address.address_1)).toContain(
        "Cumhuriyet Cad. No: 4"
      )
      expect(JSON.stringify(clean)).not.toMatch(/[\p{Cc}\p{Cf}]|\\u0000/u)
      const all = await customers().listCustomers({}, { take: null })
      expect(all.some((person) => /[\p{Cc}\p{Cf}]/u.test(person.email))).toBe(false)
      // The two bad e-mails are problem rows; everyone else moved
      expect(summaryOf(moved).counts["customer"]).toMatchObject({ created: 5 })
      const refused = summaryOf(moved).problems.filter((group) => group.kind === "customer")
      expect(refused.reduce((sum, group) => sum + group.count, 0)).toBe(2)
    })

    // M2: an account registered here is reached by the signed invitation's claim, never by e-mail
    it("never attaches old orders to an account registered here by e-mail alone", async () => {
      expect((await connect()).status).toBe(200)
      const email = String(wooCustomer(1)["email"])
      const [account] = await customers().createCustomers([
        { email, first_name: "Ayşe", has_account: true },
      ])
      expect((await run({ mode: "apply" })).status).toBe("succeeded")

      const rows = await archive()
      expect(rows.some((row) => row.customer_id === account?.id)).toBe(false)
      const [moved] = await customers().listCustomers({ email, has_account: false }, { take: null })
      expect(moved?.id).toBeDefined()
      expect(rows.find((row) => row.source_key === "1001")?.customer_id).toBe(moved?.id)
      // The account keeps only what its owner wrote; the claim (adopt.ts) moves the rest
      const [kept] = await customers().listCustomers(
        { id: account?.id ?? "" },
        { relations: ["addresses"], take: null }
      )
      expect(kept?.addresses).toHaveLength(0)
      // The moved record is invited like any other: the claim is the only way to the account
      expect(await migration().queueInvites()).toBe(3)
      const item = (
        await migration().listMigrationItems({ source: SOURCE, kind: "customer" }, { take: null })
      ).find((each) => each.source_key === "1")
      expect(item).toMatchObject({ target_id: moved?.id })
      expect(item?.invite_queued_at).not.toBeNull()
    })

    // An address is kept as written (`Elif@…`): an account-less customer here is found whatever its case
    it("finds an account-less customer here whatever the case of their stored address", async () => {
      expect((await connect()).status).toBe(200)
      const email = String(wooCustomer(2)["email"])
      const shouted = email.toUpperCase()
      const [existing] = await customers().createCustomers([{ email: shouted, first_name: "Can" }])
      const moved = await run({ mode: "apply" })
      expect(summaryOf(moved).counts["customer"]).toMatchObject({ created: 3, found: 1 })
      // No second record for the same person, and their orders on the one there was
      const same = (await customers().listCustomers({}, { take: null })).filter(
        (person) => person.email.toLowerCase() === email
      )
      expect(same.map((person) => person.id)).toEqual([existing?.id])
      expect((await archive()).find((row) => row.source_key === "1002")?.customer_id).toBe(
        existing?.id
      )
    })

    it("never invites a guest buyer", async () => {
      expect((await connect()).status).toBe(200)
      expect((await run({ mode: "apply" })).status).toBe("succeeded")
      expect(await migration().queueInvites()).toBe(3)
      const items = await migration().listMigrationItems(
        { source: SOURCE, kind: "customer" },
        { take: null }
      )
      const guests = items.filter((item) => item.source_key.startsWith("guest:"))
      expect(guests).toHaveLength(1)
      expect(guests.every((item) => item.invite_queued_at === null)).toBe(true)
      expect(
        items
          .filter((item) => !item.source_key.startsWith("guest:"))
          .every((item) => item.invite_queued_at !== null)
      ).toBe(true)
    })
  },
})
