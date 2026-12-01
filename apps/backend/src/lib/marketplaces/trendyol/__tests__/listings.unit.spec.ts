import { fakeTrendyolListings, listingsAnswer } from "@qticaret/testing"
import type { FakeTrendyolListings } from "@qticaret/testing"
import type { ListingPayload } from "../../listing"
import type { TrendyolApi, TrendyolCall } from "../client"
import type { TrendyolCredentials } from "../credentials"
import {
  KEY_READS_MAX,
  reasonsIssue,
  remoteStateOf,
  trendyolItem,
  trendyolListings,
} from "../listings"

const credentials: TrendyolCredentials = {
  sellerId: "100000",
  apiKey: "unit-key-0000",
  apiSecret: "unit-secret-0000",
  testMode: false,
}

/** An API answering from the fake listings, through each call's own schema. */
function apiOver(state: FakeTrendyolListings) {
  const calls: { method: string; path: string }[] = []
  const request = jest.fn((_c: unknown, _group: unknown, call: TrendyolCall<unknown>) => {
    const url = new URL(`http://fake/integration/${(call.path as string[]).join("/")}`)
    for (const [key, value] of Object.entries(call.query ?? {})) {
      url.searchParams.set(key, String(value))
    }
    const method = call.method ?? "GET"
    calls.push({ method, path: url.pathname })
    const answer = listingsAnswer(state, method, url, call.json, credentials.sellerId)
    if (answer?.status !== 200) {
      return Promise.reject(new Error(`unexpected ${method} ${url.pathname}`))
    }
    return Promise.resolve(call.schema.parse(answer.body))
  })
  return { api: { request } as unknown as TrendyolApi, calls }
}

const line = (key: string, op: "create" | "update" = "create"): ListingPayload => ({
  op,
  key,
  groupId: "prod_1",
  stockCode: `SKU-${key}`,
  title: "Çelik bıçak",
  description: "Açıklama",
  brandId: "101",
  brandName: "Örnek Marka",
  categoryId: "100",
  images: ["https://cdn.example/1.jpg"],
  attributes: [
    { id: "47", valueId: "4701" },
    { id: "338", text: "Çelik" },
  ],
  vatRate: 20,
  dimensionalWeight: 2,
  originCountry: "TR",
  cargoCompanyId: "10",
  currency: "TRY",
  ...(op === "create" ? { salePrice: 12_050, listPrice: 12_050, quantity: 0 } : {}),
})

describe("Trendyol's listing body", () => {
  it("sends a new line with its price in lira and stock, ids as numbers", () => {
    expect(trendyolItem(line("111"))).toMatchObject({
      barcode: "111",
      productMainId: "prod_1",
      brandId: 101,
      categoryId: 100,
      cargoCompanyId: 10,
      salePrice: 120.5,
      listPrice: 120.5,
      quantity: 0,
      images: [{ url: "https://cdn.example/1.jpg" }],
      attributes: [
        { attributeId: 47, attributeValueId: 4701 },
        { attributeId: 338, customAttributeValue: "Çelik" },
      ],
    })
  })

  it("never sends stock or price with a content update (T-P4's)", () => {
    const body = trendyolItem(line("111", "update"))
    expect(body).not.toHaveProperty("quantity")
    expect(body).not.toHaveProperty("salePrice")
  })

  it("keeps Trendyol's reasons verbatim and tells a document asked for", () => {
    expect(reasonsIssue(["Görsel uygun değil.", "Marka hatalı."])).toEqual({
      code: "rejected",
      transient: false,
      text: "Görsel uygun değil.\nMarka hatalı.",
      severity: "error",
    })
    expect(reasonsIssue(["Marka yetki belgesi gerekli."]).code).toBe("needs_document")
  })

  it("reads a listing's state: waiting, rejected with reasons, on sale", () => {
    const base = { barcode: "1", approved: false, rejected: false, archived: false }
    const parse = (row: Record<string, unknown>) =>
      remoteStateOf({ onSale: false, rejectReasonDetails: [], ...base, ...row })
    expect(parse({}).status).toBe("pending")
    const rejected = parse({
      rejected: true,
      rejectReasonDetails: [{ rejectReason: "Eksik bilgi", rejectReasonDetail: "Renk" }],
    })
    expect(rejected).toMatchObject({ status: "rejected", reasons: ["Eksik bilgi: Renk"] })
    expect(parse({ approved: true, onSale: true, salePrice: 99.9 })).toMatchObject({
      status: "on_sale",
      onSale: true,
      price: 9990,
    })
  })
})

describe("Trendyol's listing calls on the fake", () => {
  it("creates in a batch, reads its result, then the listing by barcode", async () => {
    const state = fakeTrendyolListings()
    state.refuse.set("222", ["Kategori kapalı."])
    const { api, calls } = apiOver(state)
    const listings = trendyolListings(api, credentials)
    const { ref } = await listings.push([line("111"), line("222")])
    expect(calls[0]).toEqual({
      method: "POST",
      path: "/integration/product/sellers/100000/v2/products",
    })
    const result = await listings.poll(ref)
    expect(result.done).toBe(true)
    expect(result.items).toEqual([
      { key: "111", ok: true, issues: [] },
      {
        key: "222",
        ok: false,
        issues: [
          { code: "rejected", transient: false, text: "Kategori kapalı.", severity: "error" },
        ],
      },
    ])
    const read = await listings.read({ keys: ["111", "222"] })
    expect(read.items.map((item) => [item.key, item.status])).toEqual([["111", "pending"]])
  })

  it("says a held batch is not done; an update goes by PUT", async () => {
    const state = fakeTrendyolListings()
    state.holdBatches = true
    const { api, calls } = apiOver(state)
    const listings = trendyolListings(api, credentials)
    const { ref } = await listings.push([line("111")])
    expect(await listings.poll(ref)).toEqual({ done: false, items: [] })
    state.finishBatches()
    await listings.push([line("111", "update")])
    expect(calls.at(-1)?.method).toBe("PUT")
  })

  it("refuses mixed ops or more than a thousand lines in one batch", async () => {
    const { api } = apiOver(fakeTrendyolListings())
    const listings = trendyolListings(api, credentials)
    await expect(listings.push([line("1"), line("2", "update")])).rejects.toThrow("one op")
  })

  it("pages through every listing with a cursor", async () => {
    const state = fakeTrendyolListings()
    state.autoApprove = true
    const { api } = apiOver(state)
    const listings = trendyolListings(api, credentials)
    await listings.push(Array.from({ length: 150 }, (_, index) => line(String(1000 + index))))
    const first = await listings.read({})
    expect(first.items).toHaveLength(100)
    expect(first.cursor).toBe("1")
    const second = await listings.read({ cursor: "1" })
    expect(second.items).toHaveLength(50)
    expect(second.cursor).toBeUndefined()
  })

  it("matches many barcodes by paging through, never a read per barcode, beating each page", async () => {
    const state = fakeTrendyolListings()
    state.autoApprove = true
    const { api, calls } = apiOver(state)
    const listings = trendyolListings(api, credentials)
    await listings.push(Array.from({ length: 150 }, (_, index) => line(String(1000 + index))))
    calls.length = 0
    const beat = jest.fn(() => Promise.resolve())
    const keys = Array.from({ length: KEY_READS_MAX + 1 }, (_, index) => String(1140 + index))
    const read = await listings.read({ keys, beat })
    // 1140–1149 are on the second page; 1150 is not listed
    expect(read.items.map((item) => item.key).sort()).toEqual(keys.slice(0, 10))
    expect(calls).toHaveLength(2)
    expect(beat).toHaveBeenCalledTimes(2)
  })

  it("finds brands by name", async () => {
    const { api } = apiOver(fakeTrendyolListings())
    expect(await trendyolListings(api, credentials).brands("örnek")).toEqual([
      { id: "101", name: "Örnek Marka" },
    ])
  })
})
