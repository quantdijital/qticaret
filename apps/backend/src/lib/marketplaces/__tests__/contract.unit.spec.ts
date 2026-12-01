import {
  fakeN11Account,
  fakeTrendyolAccount,
  startFakeN11,
  startFakeTrendyol,
} from "@qticaret/testing"
import type { FakeN11, FakeTrendyol } from "@qticaret/testing"
import type { FailureLog } from "../../clients/failure-log"
import type { MarketplaceAdapter } from "../adapter"
import { issueCodeOf } from "../issues"
import { createN11Adapter } from "../n11/adapter"
import { createN11Api } from "../n11/client"
import { createTrendyolAdapter } from "../trendyol/adapter"
import { createTrendyolApi } from "../trendyol/client"
import { REMOTE_ID_PATTERN } from "../types"

/**
 * The shared contract suite (docs/entegrasyonlar/pazaryeri-standardi.md
 * §5): the same scenarios against every channel's fake server. A step a
 * channel does not have yet (its capability or method missing) is skipped
 * and named in the test's title, so the gap stays visible.
 */

const market = { market: "default" }
// An adapter made before its server starts (the probe below) calls nothing
const UNSTARTED = "http://127.0.0.1:9"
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
  /** The adapter with the fake's account, or with a wrong secret. */
  adapter: (wrongSecret?: boolean) => MarketplaceAdapter
  /** Queues the fake's next answers. */
  queue: (...replies: { status: number; body?: unknown }[]) => void
  /** Puts one package changed at `changedAt` in the fake's order list; undefined: no orders yet. */
  addOrder?: (orderNumber: string, changedAt: number) => void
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
    adapter: (wrongSecret = false) =>
      createTrendyolAdapter(
        {
          channel: "trendyol",
          market: "default",
          settings: { seller_id: account.sellerId, test_mode: false },
          secrets: {
            api_key: account.apiKey,
            api_secret: wrongSecret ? "wrong-secret-value" : account.apiSecret,
          },
        },
        createTrendyolApi({ baseUrl: fake?.url ?? UNSTARTED, http })
      ),
    queue: (...replies) => fake?.queue(...replies),
  }
}

function n11Harness(): Harness {
  const account = fakeN11Account()
  let fake: FakeN11 | undefined
  return {
    name: "n11",
    start: async () => {
      fake = await startFakeN11(account)
    },
    stop: () => fake?.close() ?? Promise.resolve(),
    adapter: (wrongSecret = false) =>
      createN11Adapter(
        {
          channel: "n11",
          market: "default",
          settings: {},
          secrets: {
            app_key: account.appKey,
            app_secret: wrongSecret ? "wrong-secret-value" : account.appSecret,
          },
        },
        createN11Api({ baseUrl: fake?.url ?? UNSTARTED, http })
      ),
    queue: (...replies) => fake?.queue(...replies),
    addOrder: (orderNumber, changedAt) => {
      fake?.packages.push({
        id: Number(orderNumber),
        orderNumber,
        shipmentPackageStatus: "Created",
        currencyType: "TL",
        totalAmount: 199.9,
        orderDate: changedAt - 1000,
        lastModifiedDate: changedAt,
        lines: [{ orderLineId: 1, stockCode: "SKU-1", barcode: null, quantity: 1, price: 199.9 }],
      })
    },
  }
}

// The adapter, made before its server starts, decides which steps run
const probe = (harness: Harness): MarketplaceAdapter | null => {
  try {
    return harness.adapter()
  } catch {
    return null
  }
}

describe.each([trendyolHarness(), n11Harness()])("marketplace contract: $name", (harness) => {
  beforeAll(() => harness.start())
  afterAll(() => harness.stop())

  it("declares its capabilities and positive rate groups", () => {
    const adapter = harness.adapter()
    const capabilities = adapter.capabilities(market)
    expect(adapter.key).toBe(harness.name)
    expect(["barcode", "stock_code"]).toContain(capabilities.listingKey)
    expect(capabilities.currencies.length).toBeGreaterThan(0)
    expect(adapter.rateLimits.length).toBeGreaterThan(0)
    for (const group of adapter.rateLimits) {
      expect(Number.isInteger(group.perMinute) && group.perMinute > 0).toBe(true)
    }
  })

  it("checks the account: valid, and a refused secret is secret_invalid", async () => {
    expect(await harness.adapter().checkAccount()).toEqual({ status: "valid" })
    expect(await harness.adapter(true).checkAccount()).toEqual({ status: "secret_invalid" })
  })

  it("lists the categories as flat rows, parents first, with leaves", async () => {
    const rows = await harness.adapter().listCategories(market)
    const ids = rows.map((row) => row.remote_id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(rows.some((row) => row.leaf)).toBe(true)
    for (const row of rows) {
      expect(row.remote_id).toMatch(REMOTE_ID_PATTERN)
      if (row.parent_remote_id !== null) {
        expect(ids.indexOf(row.parent_remote_id)).toBeLessThan(ids.indexOf(row.remote_id))
        expect(row.path.endsWith(row.name)).toBe(true)
      }
    }
  })

  it("reads a leaf's attributes; a free-text brand is a required attribute", async () => {
    const adapter = harness.adapter()
    const leaf = (await adapter.listCategories(market)).find((row) => row.leaf)
    const attributes = await adapter.categoryAttributes(market, leaf?.remote_id ?? "")
    expect(attributes.length).toBeGreaterThan(0)
    for (const attribute of attributes) {
      expect(attribute.id).toMatch(REMOTE_ID_PATTERN)
      if (attribute.required && !attribute.allow_custom) {
        expect(attribute.values.length).toBeGreaterThan(0)
      }
    }
    if (adapter.capabilities(market).brands === "free_text") {
      expect(attributes.some((each) => each.required && each.allow_custom)).toBe(true)
    }
  })

  it("maps a refused call to the shared issue code", async () => {
    harness.queue({ status: 401, body: {} })
    const caught = await harness
      .adapter()
      .listCategories(market)
      .catch((error: unknown) => error)
    expect(issueCodeOf(caught)).toBe("auth")
  })

  const orders = probe(harness)?.fetchOrders && harness.addOrder ? it : it.skip
  orders(`reads the orders changed in a window, page by page (${harness.name})`, async () => {
    const adapter = harness.adapter()
    const now = Date.now()
    harness.addOrder?.("9000001", now - 60_000)
    harness.addOrder?.("9000002", now - 40 * 24 * 60 * 60 * 1000)
    const page = await adapter.fetchOrders?.(market, {
      since: new Date(now - 24 * 60 * 60 * 1000),
      until: new Date(now),
    })
    expect(page?.truncated).toBe(false)
    expect(page?.items.map((order) => order.remoteOrderNumber)).toEqual(["9000001"])
    expect(page?.items[0]).toMatchObject({ currency: "TRY", total: 19_990 })
    expect(await adapter.getOrder?.(market, "9000001")).toMatchObject({
      remoteOrderNumber: "9000001",
    })
    expect(await adapter.getOrder?.(market, "1")).toBeNull()
  })
})
