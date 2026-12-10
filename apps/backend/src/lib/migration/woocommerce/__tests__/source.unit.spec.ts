import { WOOCOMMERCE_STORE, startFakeWooCommerce, wooOrder } from "@qticaret/testing"
import type { FakeWooCommerce } from "@qticaret/testing"
import { createMemoryFailureLog } from "../../../clients/failure-log"
import type { PagedOrder, PagedPeopleSource, PeoplePage } from "../../paged"
import type { SourceCustomer } from "../../types"
import { createWooCommerceApi } from "../client"
import { openWooCommerceSource } from "../source"

/** A WooCommerce site read a page at a time (adr/0042; PR 3 of the WooCommerce move). */

const key = {
  consumerKey: `ck_${"a1b2c3d4e5".repeat(4)}`,
  consumerSecret: `cs_${"f6e7d8c9b0".repeat(4)}`,
}
const credentials = { siteUrl: "https://bicakatolyesi.com.tr", ...key }
const failures = createMemoryFailureLog()

/** The source's paged lists: a WooCommerce source always has them. */
const pagedOf = (source: { paged?: PagedPeopleSource | undefined }): PagedPeopleSource => {
  if (!source.paged) {
    throw new Error("a paged source")
  }
  return source.paged
}

async function all<T>(pages: AsyncIterable<PeoplePage<T>>): Promise<PeoplePage<T>[]> {
  const read: PeoplePage<T>[] = []
  for await (const page of pages) {
    read.push(page)
  }
  return read
}

describe("WooCommerce source", () => {
  let fake: FakeWooCommerce
  const open = (since: Date | null = null) =>
    openWooCommerceSource(
      createWooCommerceApi(credentials, {
        origin: fake.url,
        sleep: () => Promise.resolve(),
        failureLog: () => failures,
      }),
      credentials.siteUrl,
      { since, piiKey: Buffer.alloc(32, 7) }
    )

  beforeEach(async () => {
    fake = await startFakeWooCommerce(key, { data: structuredClone(WOOCOMMERCE_STORE) })
  })

  afterEach(async () => {
    await fake.close()
  })

  it("refuses a shop selling in another currency before reading anything else", async () => {
    fake.data.currency = "EUR"
    await expect(open()).rejects.toMatchObject({
      safeMessage: "migration.woocommerce_currency",
    })
    expect(fake.calls.map((call) => call.path)).toEqual(["/wp-json/wc/v3/data/currencies/current"])
  })

  it("reads every account oldest first, leaving staff out and counting bent records", async () => {
    fake.data.lists["customers"]?.push({ id: 9, email: 42, role: "customer" })
    const { source, notMoved } = await open()
    expect(source.id).toBe("woocommerce:bicakatolyesi.com.tr")
    const pages = await all<SourceCustomer>(pagedOf(source).customers(1))
    expect(pages.flatMap((page) => page.items.map((customer) => customer.source_key))).toEqual([
      "1",
      "2",
      "3",
    ])
    expect(pages.flatMap((page) => page.problems)).toEqual([
      { source_key: "9", key: "migration.woocommerce_customer_invalid" },
    ])
    expect(fake.calls.find((call) => call.path.endsWith("/customers"))?.query).toMatchObject({
      role: "all",
      orderby: "id",
      order: "asc",
      per_page: "100",
    })
    expect(notMoved()).toMatchObject({
      coupons: 2,
      staff_accounts: 1,
      foreign_addresses: 1,
      unreadable_customers: 1,
    })
  })

  it("reads orders with their guests, fetching refunds and notes only when asked", async () => {
    const subscription = wooOrder(4, 1)
    const [line] = subscription["line_items"] as Record<string, unknown>[]
    subscription["line_items"] = [
      { ...line, product_id: 12 },
      { ...line, product_id: 11 },
    ]
    fake.data.lists["orders"]?.push(subscription, {
      id: 1005,
      status: "completed",
      date_created_gmt: "2024-03-10T10:00:00",
      date_modified_gmt: "2024-03-10T10:00:00",
    })
    const { source, notMoved } = await open(new Date("2024-01-02T00:00:00Z"))
    const pages = await all<PagedOrder>(pagedOf(source).orders(1, new Date("2024-02-01T00:00:00Z")))
    const orders = pages.flatMap((page) => page.items)
    expect(orders.map((item) => item.order.source_key)).toEqual(["1001", "1002", "1003", "1004"])
    expect(pages.flatMap((page) => page.problems)).toEqual([
      { source_key: "1005", key: "migration.order_invalid" },
    ])
    expect(fake.calls.find((call) => call.path.endsWith("/orders"))?.query).toMatchObject({
      status: "any",
      orderby: "id",
      order: "asc",
      dates_are_gmt: "true",
      after: "2024-01-02T00:00:00",
      modified_after: "2024-02-01T00:00:00",
    })
    expect(orders.map((item) => item.guest?.source_key ?? null)).toEqual([
      null,
      null,
      expect.stringMatching(/^guest:[0-9a-f]{64}$/),
      null,
    ])
    expect(fake.calls.some((call) => call.path.includes("/notes"))).toBe(false)
    const whole = await orders[1]?.whole()
    expect(whole?.order?.full?.detail.refunds).toEqual([
      { at: "2024-03-05T09:30:00.000Z", total: "574.95", reason: "Kutusu hasarlı geldi" },
    ])
    expect(whole?.order?.full?.detail.notes.map((note) => note.customer)).toEqual([
      false,
      false,
      true,
    ])
    expect(notMoved()).toMatchObject({
      subscription_lines: 1,
      virtual_lines: 2,
      downloadable_lines: 1,
      unknown_meta_orders: 1,
      refused_orders: 1,
    })
  })

  it("stops with a retryable error when the site turns it away half-way", async () => {
    const { source } = await open()
    fake.rateLimit(20, 0, 1)
    await expect(all(pagedOf(source).orders(1, null))).rejects.toMatchObject({
      providerCode: "woocommerce.site_busy",
      retryable: true,
    })
    fake.rateLimit(0)
  })
})
