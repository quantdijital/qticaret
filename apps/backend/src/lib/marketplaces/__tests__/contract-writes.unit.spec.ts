import {
  fakeN11Account,
  fakeTrendyolAccount,
  startFakeN11,
  startFakeTrendyol,
} from "@qticaret/testing"
import type { FakeN11, FakeTrendyol } from "@qticaret/testing"
import type { FailureLog } from "../../clients/failure-log"
import type { MarketplaceAdapter, PackageRef } from "../adapter"
import type { ListingPayload } from "../listing"
import { createN11Adapter } from "../n11/adapter"
import { createN11Api } from "../n11/client"
import { createTrendyolAdapter } from "../trendyol/adapter"
import { createTrendyolApi } from "../trendyol/client"

/**
 * The shared contract suite's write steps (docs/entegrasyonlar/
 * pazaryeri-standardi.md §5), the same scenarios against every channel's
 * fake: a listing sent, its batch read and the listing found; stock and
 * price sent and read back in the same kuruş (no unit drift, review
 * check 1); a package acknowledged (Picking) and read back so. A step a
 * channel has no method for is skipped and named in the title.
 */

const market = { market: "default" }
const quiet = () => undefined
const http = {
  sleep: () => Promise.resolve(),
  logger: { error: quiet, warn: quiet, info: quiet, debug: quiet },
  failureLog: (): FailureLog => ({
    note: () => Promise.resolve(),
    recent: () => Promise.resolve([]),
  }),
}

interface Harness {
  name: string
  start: () => Promise<void>
  stop: () => Promise<void>
  adapter: () => MarketplaceAdapter
  /** A new package of one line in the fake, `Created`. */
  newPackage: (key: string) => { orderNumber: string; ref: PackageRef }
}

function trendyolHarness(): Harness {
  const account = fakeTrendyolAccount()
  let fake: FakeTrendyol | undefined
  return {
    name: "trendyol",
    start: async () => {
      fake = await startFakeTrendyol(account)
    },
    stop: () => fake?.close() ?? Promise.resolve(),
    adapter: () =>
      createTrendyolAdapter(
        {
          channel: "trendyol",
          market: "default",
          settings: { seller_id: account.sellerId, test_mode: false },
          secrets: { api_key: account.apiKey, api_secret: account.apiSecret },
        },
        createTrendyolApi({ baseUrl: fake?.url ?? "http://127.0.0.1:9", http })
      ),
    newPackage: (key) => {
      const pkg = fake?.orders.add([{ barcode: key, amount: 100 }])
      if (!pkg) {
        throw new Error("fake not started")
      }
      return {
        orderNumber: pkg.orderNumber,
        ref: {
          remotePackageId: String(pkg.id),
          lines: pkg.lines.map((line) => ({ remoteLineId: String(line.id), quantity: 1 })),
        },
      }
    },
  }
}

function n11Harness(): Harness {
  const account = fakeN11Account()
  let fake: FakeN11 | undefined
  let next = 5_000_000
  return {
    name: "n11",
    start: async () => {
      fake = await startFakeN11(account)
    },
    stop: () => fake?.close() ?? Promise.resolve(),
    adapter: () =>
      createN11Adapter(
        {
          channel: "n11",
          market: "default",
          settings: { shipment_template: "Standart Kargo", preparing_days: 2 },
          secrets: { app_key: account.appKey, app_secret: account.appSecret },
        },
        createN11Api({ baseUrl: fake?.url ?? "http://127.0.0.1:9", http })
      ),
    newPackage: (key) => {
      next += 2
      const now = Date.now()
      fake?.packages.push({
        id: next,
        orderNumber: String(next),
        shipmentPackageStatus: "Created",
        currencyType: "TL",
        totalAmount: 100,
        orderDate: now,
        lastModifiedDate: now,
        lines: [{ orderLineId: next + 1, stockCode: key, barcode: key, quantity: 1, price: 100 }],
      })
      return {
        orderNumber: String(next),
        ref: {
          remotePackageId: String(next),
          lines: [{ remoteLineId: String(next + 1), quantity: 1 }],
        },
      }
    },
  }
}

const payload = (key: string): ListingPayload => ({
  op: "create",
  key,
  groupId: "prod_contract",
  stockCode: key,
  title: "Sözleşme deneme bıçağı paslanmaz",
  description: "<p>Deneme</p>",
  brandId: "1",
  brandName: "Deneme",
  categoryId: "1001",
  images: ["https://cdn.example.com/a.jpg"],
  attributes: [{ id: "2", valueId: "20" }],
  vatRate: 20,
  dimensionalWeight: 1,
  originCountry: null,
  cargoCompanyId: "10",
  currency: "TRY",
  salePrice: 19_990,
  listPrice: 19_990,
  quantity: 0,
})

const probe = (harness: Harness): MarketplaceAdapter => harness.adapter()

describe.each([trendyolHarness(), n11Harness()])(
  "marketplace contract writes: $name",
  (harness) => {
    beforeAll(() => harness.start())
    afterAll(() => harness.stop())
    const adapter = probe(harness)
    const key = `CT-${harness.name}-0001`

    const listings =
      adapter.pushListings && adapter.pollListings && adapter.readListings ? it : it.skip
    listings(`sends a listing, reads its batch and finds it (${harness.name})`, async () => {
      const live = harness.adapter()
      const { ref } = (await live.pushListings?.(market, [payload(key)])) ?? { ref: "" }
      expect(ref).not.toBe("")
      const poll = await live.pollListings?.(market, ref)
      expect(poll).toEqual({ done: true, items: [{ key, ok: true, issues: [] }] })
      const found = await live.readListings?.(market, { keys: [key] })
      expect(found?.items.map((item) => item.key)).toEqual([key])
    })

    const stock =
      adapter.pushStockPrice && adapter.pollStockPrice && adapter.readListings ? it : it.skip
    stock(`sends stock and price and reads the same kuruş back (${harness.name})`, async () => {
      const live = harness.adapter()
      const sent = await live.pushStockPrice?.(market, [
        { key, quantity: 7, salePrice: 12_345, listPrice: 15_000, currency: "TRY" },
      ])
      expect(sent?.failed).toEqual([])
      const poll = await live.pollStockPrice?.(market, sent?.ref ?? "")
      expect(poll?.items).toEqual([{ key, ok: true, issues: [] }])
      const [state] = (await live.readListings?.(market, { keys: [key] }))?.items ?? []
      expect(state).toMatchObject({ key, stock: 7, price: 12_345, currency: "TRY" })
    })

    const ack = adapter.acknowledge && adapter.getOrder ? it : it.skip
    ack(`acknowledges a package (Picking) and reads it so (${harness.name})`, async () => {
      const live = harness.adapter()
      const { orderNumber, ref } = harness.newPackage(key)
      await live.acknowledge?.(market, ref)
      expect(await live.getOrder?.(market, orderNumber)).toMatchObject({ stage: "picking" })
    })
  }
)
