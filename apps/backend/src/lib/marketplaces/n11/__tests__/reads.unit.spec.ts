import { FAKE_N11_BRAND, startFakeN11 } from "@qticaret/testing"
import type { FakeN11, FakeN11Package } from "@qticaret/testing"
import {
  N11_BRAND_ATTRIBUTE_ID,
  fetchN11CategoryAttributes,
  fetchN11CategoryTree,
  n11AttributesOf,
} from "../catalog"
import { createN11Api } from "../client"
import type { N11Credentials } from "../credentials"
import { N11_MAX_WINDOW_MS, N11_PAGE_SIZE, fetchN11Orders, getN11Order } from "../orders"

const DAY = 24 * 60 * 60 * 1000

describe("N11 reads: catalogue and orders (developer.n11.com)", () => {
  let fake: FakeN11
  let credentials: N11Credentials
  const api = () => createN11Api({ baseUrl: fake.url, http: { sleep: () => Promise.resolve() } })
  const pkg = (orderNumber: string, changedAt: number): FakeN11Package => ({
    id: Number(orderNumber),
    orderNumber,
    shipmentPackageStatus: "Picking",
    currencyType: "TL",
    totalAmount: 250.5,
    orderDate: changedAt - DAY,
    lastModifiedDate: changedAt,
    lines: [
      { orderLineId: 11, stockCode: "SKU-A", barcode: "8690000000001", quantity: 2, price: 100 },
      { orderLineId: 12, stockCode: "SKU-B", barcode: null, quantity: 1, price: 50.5 },
    ],
  })

  beforeAll(async () => {
    fake = await startFakeN11()
    credentials = { appKey: fake.account.appKey, appSecret: fake.account.appSecret }
  })
  afterAll(() => fake.close())
  beforeEach(() => {
    fake.requests.length = 0
    fake.packages.length = 0
  })

  it("flattens the tree: a null subCategories is a leaf", async () => {
    const rows = await fetchN11CategoryTree(api(), credentials)
    expect(fake.requests.map((request) => request.path)).toEqual(["/cdn/categories"])
    expect(rows.find((row) => row.remote_id === "1002")).toEqual({
      remote_id: "1002",
      parent_remote_id: "1001",
      name: "Elbise",
      path: "Moda > Kadın Giyim > Elbise",
      leaf: true,
    })
    expect(rows.filter((row) => row.leaf).map((row) => row.remote_id)).toEqual([
      "1002",
      "1004",
      "2001",
    ])
  })

  it("reads a category's attributes with their values; the brand is attribute 1", async () => {
    const attributes = await fetchN11CategoryAttributes(api(), credentials, "1002")
    expect(fake.requests.map((request) => request.path)).toEqual(["/cdn/category/1002/attribute"])
    expect(N11_BRAND_ATTRIBUTE_ID).toBe(String(FAKE_N11_BRAND))
    expect(attributes[0]).toEqual({
      id: "1",
      name: "Marka",
      required: true,
      allow_custom: true,
      varianter: false,
      slicer: false,
      values: [],
    })
    expect(attributes.find((each) => each.name === "Renk")).toMatchObject({
      required: true,
      allow_custom: false,
      varianter: true,
      slicer: true,
      values: [
        { id: "5001", name: "Siyah" },
        { id: "5002", name: "Beyaz" },
      ],
    })
  })

  it("keeps the brand required and free text whatever a category says, and drops repeats", () => {
    const attributes = n11AttributesOf({
      categoryAttributes: [
        {
          attributeId: 1,
          attributeName: "Marka",
          isMandatory: false,
          isVariant: false,
          isSlicer: false,
          isCustomValue: false,
          attributeValues: null,
        },
        {
          attributeId: 1,
          attributeName: "Marka",
          isMandatory: false,
          isVariant: false,
          isSlicer: false,
          isCustomValue: false,
          attributeValues: null,
        },
      ],
    })
    expect(attributes).toEqual([
      expect.objectContaining({ id: "1", required: true, allow_custom: true }),
    ])
    expect(n11AttributesOf({ categoryAttributes: null })).toEqual([])
  })

  it("reads the packages changed in the window as orders, in kuruş and TRY", async () => {
    const now = Date.now()
    fake.packages.push(pkg("5001", now - 1000), pkg("5002", now - 20 * DAY))
    const page = await fetchN11Orders(api(), credentials, {
      since: new Date(now - DAY),
      until: new Date(now),
    })
    expect(page).toEqual({
      items: [
        {
          remoteOrderNumber: "5001",
          remotePackageId: "5001",
          remoteStatus: "Picking",
          stage: "picking",
          currency: "TRY",
          total: 25_050,
          createdAt: new Date(now - 1000 - DAY),
          updatedAt: new Date(now - 1000),
          lines: [
            {
              remoteLineId: "11",
              barcode: "8690000000001",
              stockCode: "SKU-A",
              quantity: 2,
              unitPrice: 10_000,
              title: null,
              commissionRate: null,
              commissionAmount: null,
              sellerDiscount: 0,
              marketplaceDiscount: 0,
              vatRate: null,
              cancelled: false,
            },
            {
              remoteLineId: "12",
              barcode: null,
              stockCode: "SKU-B",
              quantity: 1,
              unitPrice: 5050,
              title: null,
              commissionRate: null,
              commissionAmount: null,
              sellerDiscount: 0,
              marketplaceDiscount: 0,
              vatRate: null,
              cancelled: false,
            },
          ],
          // No address, carrier or deadline in this package: read as none
          shippingAddress: null,
          billingAddress: null,
          buyerKind: "individual",
          shipBy: null,
          trackingNumber: null,
          carrierName: null,
        },
      ],
      truncated: false,
    })
    expect(fake.requests[0]?.query).toMatchObject({
      size: String(N11_PAGE_SIZE),
      page: "0",
      orderByField: "true",
    })
  })

  it("cuts a window longer than 15 days and says so; the job asks again from its end", async () => {
    const since = new Date(Date.now() - 30 * DAY)
    const page = await fetchN11Orders(api(), credentials, { since, until: new Date() })
    expect(page.truncated).toBe(true)
    const query = fake.requests[0]?.query ?? {}
    expect(Number(query["endDate"]) - Number(query["startDate"])).toBe(N11_MAX_WINDOW_MS)
  })

  it("pages by 100 with a cursor until the last page", async () => {
    const now = Date.now()
    for (let index = 0; index < N11_PAGE_SIZE + 5; index += 1) {
      fake.packages.push(pkg(String(7000 + index), now - 10_000 + index))
    }
    const window = { since: new Date(now - DAY), until: new Date(now) }
    const first = await fetchN11Orders(api(), credentials, window)
    expect([first.items.length, first.cursor, first.truncated]).toEqual([100, "1", false])
    const second = await fetchN11Orders(api(), credentials, {
      ...window,
      cursor: first.cursor ?? "",
    })
    expect([second.items.length, second.cursor]).toEqual([5, undefined])
    await expect(fetchN11Orders(api(), credentials, { ...window, cursor: "x" })).rejects.toThrow(
      "unknown order cursor"
    )
  })

  it("finds one order by its number; none is null", async () => {
    fake.packages.push(pkg("8001", Date.now()))
    expect(await getN11Order(api(), credentials, "8001")).toMatchObject({
      remoteOrderNumber: "8001",
    })
    expect(await getN11Order(api(), credentials, "8002")).toBeNull()
  })
})
