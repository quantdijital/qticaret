import { startFakeN11 } from "@qticaret/testing"
import type { FakeN11 } from "@qticaret/testing"
import { nextPushStep } from "../../fulfillment"
import { issueOf } from "../../issues"
import type { ListingPayload } from "../../listing"
import { N11_CAPABILITIES } from "../adapter"
import { createN11Api } from "../client"
import type { N11Credentials } from "../credentials"
import { n11ListingDefaultsOf } from "../credentials"
import { n11Listings, n11Sku } from "../listings"
import { n11AddressOf } from "../order-fields"
import { n11StockPrice, n11StockPriceLine } from "../stock-price"
import { n11Lira, pollN11Task } from "../tasks"

const defaults = { shipmentTemplate: "Standart Kargo", preparingDays: 2 }

const line = (over: Partial<ListingPayload> = {}): ListingPayload => ({
  op: "create",
  key: "8690000000001",
  groupId: "prod_1",
  stockCode: "SKU-1",
  title: "Paslanmaz çelik şef bıçağı",
  description: "<p>Şef bıçağı</p>",
  brandId: null,
  brandName: "Atölye",
  categoryId: "1002",
  images: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg"],
  attributes: [{ id: "2", valueId: "21" }],
  vatRate: 20,
  dimensionalWeight: 1,
  originCountry: null,
  cargoCompanyId: null,
  currency: "TRY",
  salePrice: 19_990,
  listPrice: 24_990,
  quantity: 0,
  ...over,
})

describe("N11 writes over REST (developer.n11.com)", () => {
  let fake: FakeN11
  let credentials: N11Credentials
  const api = () => createN11Api({ baseUrl: fake.url, http: { sleep: () => Promise.resolve() } })

  beforeAll(async () => {
    fake = await startFakeN11()
    credentials = { appKey: fake.account.appKey, appSecret: fake.account.appSecret }
  })
  afterAll(() => fake.close())

  it("builds a new SKU: our barcode as the stock code, lira with two decimals, the brand as attribute 1", () => {
    expect(n11Sku(line(), defaults)).toMatchObject({
      stockCode: "8690000000001",
      barcode: "8690000000001",
      productMainId: "prod_1",
      shipmentTemplate: "Standart Kargo",
      preparingDay: 2,
      categoryId: 1002,
      salePrice: 199.9,
      listPrice: 249.9,
      currencyType: "TL",
      images: [
        { url: "https://cdn.example.com/1.jpg", order: 1 },
        { url: "https://cdn.example.com/2.jpg", order: 2 },
      ],
      attributes: [
        { id: 2, valueId: 21, customValue: null },
        { id: 1, valueId: null, customValue: "Atölye" },
      ],
    })
  })

  it("an update carries no title, image, category or price (N11 changes those itself)", () => {
    const sku = n11Sku(line({ op: "update" }), defaults)
    expect(Object.keys(sku).sort()).toEqual(
      [
        "attributes",
        "description",
        "preparingDay",
        "productMainId",
        "shipmentTemplate",
        "stockCode",
        "vatRate",
      ].sort()
    )
  })

  it("kuruş → lira → kuruş does not drift, and the list price is never under the sale price", () => {
    for (const kurus of [1, 99, 19_990, 1_234_567, 99_999_999]) {
      expect(Math.round(n11Lira(kurus) * 100)).toBe(kurus)
    }
    expect(
      n11StockPriceLine({
        key: "K",
        quantity: 3,
        salePrice: 10_050,
        listPrice: 9_000,
        currency: "TRY",
      })
    ).toEqual({
      stockCode: "K",
      quantity: 3,
      salePrice: 100.5,
      listPrice: 100.5,
      currencyType: "TL",
    })
  })

  it("reads the template and days from the account; none without a template", () => {
    expect(n11ListingDefaultsOf({ settings: {} })).toBeNull()
    expect(n11ListingDefaultsOf({ settings: { shipment_template: " Kargo " } })).toEqual({
      shipmentTemplate: "Kargo",
      preparingDays: 3,
    })
  })

  it("sends a task, reads a failed line with N11's reason, and finds the listing", async () => {
    fake.products.failSku.set("FAILS", "Kategori özelliği eksik")
    const listings = n11Listings(api(), credentials, defaults)
    const { ref } = await listings.push([line(), line({ key: "FAILS" })])
    const poll = await pollN11Task(api(), credentials, ref)
    expect(poll.done).toBe(true)
    expect(poll.items).toEqual([
      { key: "8690000000001", ok: true, issues: [] },
      {
        key: "FAILS",
        ok: false,
        issues: [
          {
            code: "rejected",
            transient: false,
            text: "Kategori özelliği eksik",
            severity: "error",
          },
        ],
      },
    ])
    const read = await listings.read({ keys: ["8690000000001", "NOT-THERE"] })
    expect(read.items).toEqual([
      expect.objectContaining({ key: "8690000000001", status: "pending", price: 19_990 }),
    ])
    const body = fake.bodies.at(-2)?.body as { payload: { integrator: string } }
    expect(body.payload.integrator).toBe("QTicaret")
  })

  it("a task refused whole is a rejected issue with N11's words; no template sends nothing", async () => {
    const stock = n11StockPrice(api(), credentials)
    await stock.push([
      { key: "8690000000001", quantity: 1, salePrice: 100, listPrice: 100, currency: "TRY" },
    ])
    const before = fake.requests.length
    const refused = await n11Listings(api(), credentials, defaults)
      .push([line({ key: "" })])
      .catch((error: unknown) => error)
    expect(issueOf(refused)).toMatchObject({ code: "rejected", text: "stockCode zorunludur" })
    const none = await n11Listings(api(), credentials, null)
      .push([line()])
      .catch((error: unknown) => error)
    expect(issueOf(none)).toMatchObject({ code: "rejected", transient: false })
    expect(issueOf(none).text).not.toBe("")
    expect(fake.requests.length).toBe(before + 1)
  })

  it("refuses a bad stock line before any call: fractional kuruş, a zero price, too much stock", async () => {
    const stock = n11StockPrice(api(), credentials)
    const item = { key: "K", quantity: 1, salePrice: 100, listPrice: 100, currency: "TRY" }
    await expect(stock.push([{ ...item, salePrice: 10.5 }])).rejects.toThrow("whole kuruş")
    await expect(stock.push([{ ...item, salePrice: 0 }])).rejects.toThrow("whole kuruş")
    await expect(stock.push([{ ...item, quantity: 1_000_000 }])).rejects.toThrow("999999")
    await expect(stock.push([{ ...item, currency: "EUR" }])).rejects.toThrow("TRY")
  })

  it("reads an address from one full name; nothing without a street or city", () => {
    expect(
      n11AddressOf({
        fullName: "Ayşe Nur Yılmaz",
        address: "Atatürk Cd. 1",
        city: "İzmir",
        gsm: "5550000000",
      })
    ).toMatchObject({
      firstName: "Ayşe Nur",
      lastName: "Yılmaz",
      line1: "Atatürk Cd. 1",
      countryCode: "tr",
    })
    expect(n11AddressOf({ fullName: "Ayşe" })).toBeNull()
  })

  it("stops a package after Picking: N11 takes no invoiced status", () => {
    const state = {
      stage: "picking",
      last_pushed_status: "picking",
      push_target: "invoiced",
      invoice_number: "ABC2026000000001",
      own_tracking_number: null,
      fulfillment_mode: "marketplace_label",
      superseded_by: null,
    }
    expect(nextPushStep(state)).toBe("invoiced")
    expect(nextPushStep(state, N11_CAPABILITIES)).toBeNull()
    expect(
      nextPushStep({ ...state, stage: "created", last_pushed_status: null }, N11_CAPABILITIES)
    ).toBe("picking")
  })
})
