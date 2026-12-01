import type { RemoteOrderLine } from "../adapter"
import { stripBuyerData, buyerValuesOf } from "../buyer-redact"
import { moneyHolds, planOrder } from "../order-plan"
import { failureCode } from "../../../workflows/marketplace/orders-reads"

/** The PR #644 review's findings on the pure side (O5, D5, the line summary). */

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

const listings = new Map([["B-1", { id: "l1", variant_id: "v1", product_id: "p1" }]])
const vatOf = () => 20

describe("money that cannot be (O5)", () => {
  it("holds for a plain line and discounts up to what the line costs", () => {
    expect(moneyHolds(line("1"))).toBe(true)
    expect(moneyHolds(line("1", { sellerDiscount: 15_000, marketplaceDiscount: 5_000 }))).toBe(true)
  })

  it.each([
    ["a negative price", { unitPrice: -1 }],
    ["a negative seller discount", { sellerDiscount: -100 }],
    ["a negative marketplace discount", { marketplaceDiscount: -100 }],
    ["discounts past the line", { sellerDiscount: 15_000, marketplaceDiscount: 5_001 }],
  ])("refuses %s", (_name, over) => {
    expect(moneyHolds(line("1", over))).toBe(false)
  })

  it("places no line of such money: the plan names it invalid and adds nothing up", () => {
    const plan = planOrder({
      lines: [line("1", { marketplaceDiscount: -500 })],
      listingKey: "barcode",
      listings,
      vatOf,
    })
    expect(plan.invalid).toEqual(["#1"])
    expect(plan.lines).toEqual([])
    expect(plan.computedTotal).toBe(0)
  })
})

describe("the line summary (packing slip, invoice)", () => {
  it("writes the variant's titles, SKU and image on the line", () => {
    const plan = planOrder({
      lines: [line("1")],
      listingKey: "barcode",
      listings,
      vatOf,
      summaryOf: () => ({
        product_title: "Şef Bıçağı",
        variant_title: "20 cm",
        variant_sku: "SEF-20",
        thumbnail: null,
      }),
    })
    expect(plan.lines[0]?.item).toMatchObject({
      product_title: "Şef Bıçağı",
      variant_title: "20 cm",
      variant_sku: "SEF-20",
    })
    expect(plan.lines[0]?.item).not.toHaveProperty("thumbnail")
  })
})

describe("issue text (D5)", () => {
  it("masks a short name only as a word of its own", () => {
    const values = buyerValuesOf({
      shippingAddress: {
        firstName: "Su",
        lastName: "Ay",
        line1: "Lale Sokak 1",
        city: "İstanbul",
        countryCode: "TR",
      },
    })
    expect(stripBuyerData("Alıcı Su Ay, Sultan Ayvansaray", values)).toBe(
      "Alıcı ••• •••, Sultan Ayvansaray"
    )
  })

  it("names a failure by its code or class, never its message", () => {
    const unique = Object.assign(new Error('duplicate key (remote_line_id)=(77) "Su Ay"'), {
      code: "23505",
    })
    expect(failureCode(unique)).toBe("23505")
    expect(failureCode(new TypeError("Ayşe Yılmaz not found"))).toBe("TypeError")
    expect(failureCode({ code: "has spaces and a name" })).toBe("unknown")
    expect(failureCode("text")).toBe("unknown")
  })
})
