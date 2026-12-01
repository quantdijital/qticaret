import type { RemoteOrder, RemoteOrderLine } from "../adapter"
import { buyerValuesOf, stripBuyerData } from "../buyer-redact"
import {
  MARKETPLACE_DISCOUNT_CODE,
  SELLER_DISCOUNT_CODE,
  lineNet,
  orderLinesOf,
  planOrder,
  remoteTotalOf,
} from "../order-plan"
import { stageOf } from "../stages"

const line = (id: string, over: Partial<RemoteOrderLine> = {}): RemoteOrderLine => ({
  remoteLineId: id,
  barcode: `B-${id}`,
  stockCode: `S-${id}`,
  quantity: 2,
  unitPrice: 10_000,
  title: `Bıçak ${id}`,
  sellerDiscount: 0,
  marketplaceDiscount: 0,
  ...over,
})

const pkg = (
  id: string,
  lines: RemoteOrderLine[],
  over: Partial<RemoteOrder> = {}
): RemoteOrder => ({
  remoteOrderNumber: "900",
  remotePackageId: id,
  remoteStatus: "Created",
  stage: "created",
  currency: "TRY",
  total: lines.reduce((sum, each) => sum + lineNet(each), 0),
  createdAt: new Date(1000),
  updatedAt: new Date(2000),
  lines,
  ...over,
})

const listings = new Map([
  ["B-1", { id: "l1", variant_id: "v1", product_id: "p1" }],
  ["B-2", { id: "l2", variant_id: "v2", product_id: "p2" }],
])

describe("planOrder", () => {
  it("keeps the marketplace's money: unit price, both discounts as adjustments, KDV inclusive", () => {
    const plan = planOrder({
      lines: [line("1", { sellerDiscount: 1_000, marketplaceDiscount: 550, vatRate: 20 })],
      listingKey: "barcode",
      listings,
      vatOf: () => 10,
    })
    expect(plan.unmatched).toEqual([])
    expect(plan.computedTotal).toBe(20_000 - 1_000 - 550)
    const item = plan.lines[0]?.item
    expect(item).toMatchObject({
      variant_id: "v1",
      product_id: "p1",
      quantity: 2,
      unit_price: 100,
      is_tax_inclusive: true,
      tax_lines: [{ rate: 20 }],
      metadata: { marketplace_line_id: "1" },
    })
    expect(item?.adjustments).toEqual([
      expect.objectContaining({ code: SELLER_DISCOUNT_CODE, amount: 10 }),
      expect.objectContaining({ code: MARKETPLACE_DISCOUNT_CODE, amount: 5.5 }),
    ])
  })

  it("takes the variant's rate where the marketplace gives none (adr/0007)", () => {
    const plan = planOrder({ lines: [line("2")], listingKey: "barcode", listings, vatOf: () => 10 })
    expect(plan.lines[0]?.item.tax_lines[0]?.rate).toBe(10)
    expect(plan.lines[0]?.item.adjustments).toEqual([])
  })

  it("names the keys no listing carries, by the channel's listing key", () => {
    const plan = planOrder({
      lines: [line("1"), line("7"), line("8", { stockCode: null, barcode: null })],
      listingKey: "barcode",
      listings,
      vatOf: () => 20,
    })
    expect(plan.unmatched).toEqual(["B-7", "#8"])
    expect(plan.lines).toHaveLength(1)
    const byStock = planOrder({
      lines: [line("1")],
      listingKey: "stock_code",
      listings,
      vatOf: () => 20,
    })
    expect(byStock.unmatched).toEqual(["S-1"])
  })
})

describe("orderLinesOf and remoteTotalOf", () => {
  it("counts a split's line once, in its newest package, and leaves cancelled lines out", () => {
    const first = pkg("A", [line("1"), line("2")], { updatedAt: new Date(1000) })
    const moved = pkg("B", [line("2")], { updatedAt: new Date(3000) })
    const left = pkg("A", [line("1")], { updatedAt: new Date(2000) })
    expect(orderLinesOf([moved, first, left]).map((each) => each.remoteLineId)).toEqual(["1", "2"])
    expect(remoteTotalOf([first, left, moved])).toBe(40_000)
    expect(orderLinesOf([pkg("C", [line("3", { cancelled: true })])])).toEqual([])
  })

  it("leaves unpacked and cancelled packages out of the total", () => {
    const gone = pkg("A", [line("1")], { stage: "unpacked" })
    const cancelled = pkg("C", [line("3")], { stage: "cancelled" })
    expect(remoteTotalOf([gone, cancelled, pkg("B", [line("2")])])).toBe(20_000)
  })
})

describe("stageOf", () => {
  it("reads both marketplaces' words without case", () => {
    expect(stageOf("Awaiting")).toBe("awaiting")
    expect(stageOf("UnPacked")).toBe("unpacked")
    expect(stageOf("Unpacked")).toBe("unpacked")
    expect(stageOf("AtCollectionPoint")).toBe("shipped")
    expect(stageOf("Teleported")).toBe("unknown")
    expect(stageOf(null)).toBe("unknown")
  })
})

describe("stripBuyerData", () => {
  it("masks the buyer's name, address, phone, e-mail and TCKN in an issue's text", () => {
    const order = {
      shippingAddress: {
        firstName: "Ayşe",
        lastName: "Yılmaz",
        line1: "Çiçek Sk. No: 3",
        city: "İzmir",
        countryCode: "tr",
        phone: "0555 111 22 33",
      },
      billingAddress: null,
    }
    const text = stripBuyerData(
      "Ayşe Yılmaz, Çiçek Sk. No: 3, 0555 111 22 33, a.y@example.com, TC 12345678901: stok yok",
      buyerValuesOf(order)
    )
    expect(text).not.toMatch(/Ayşe|Yılmaz|Çiçek|0555|example|12345678901/)
    expect(text).toContain("stok yok")
  })
})
