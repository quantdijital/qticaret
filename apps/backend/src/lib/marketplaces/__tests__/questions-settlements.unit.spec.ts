import { answerLengthOk, contactWarnings, maskName } from "../questions"
import { liraToKurus, netAfterCommission, summarize } from "../settlements"
import { remoteQuestionOfTrendyol, trendyolQuestionsSchema } from "../trendyol/qna"
import { remoteSettlementOfTrendyol, trendyolSettlementsSchema } from "../trendyol/settlements"

describe("marketplace questions", () => {
  it("masks a name word by word, whatever the marketplace sent", () => {
    expect(maskName("Ayşe Yılmaz")).toBe("A*** Y***")
    expect(maskName("  ")).toBeNull()
    expect(maskName(null)).toBeNull()
  })

  it("checks the answer's 10–2000 characters on the trimmed text", () => {
    expect(answerLengthOk("   kısa    ")).toBe(false)
    expect(answerLengthOk("Merhaba, stokta var.")).toBe(true)
    expect(answerLengthOk("a".repeat(2001))).toBe(false)
  })

  it("warns of a phone, an e-mail or a link in the answer", () => {
    expect(contactWarnings("Bizi 0532 123 45 67 numarasından arayın")).toEqual(["phone"])
    expect(contactWarnings("satis@ornek.com adresine yazın")).toEqual(["email"])
    expect(contactWarnings("www.ornek.com.tr sitemize bakın")).toEqual(["url"])
    expect(contactWarnings("Ürün 20 cm, çelik.")).toEqual([])
  })

  it("reads a Trendyol question without the asker's id, its name masked", () => {
    const body = trendyolQuestionsSchema.parse({
      content: [
        {
          id: 77,
          text: "  Bıçak bulaşık makinesine girer mi?  ",
          creationDate: 1_764_000_000_000,
          status: "REJECTED",
          productName: "Şef bıçağı",
          productMainId: 12,
          webUrl: "http://bad.example",
          userName: "Mehmet Kaya",
          customerId: 99,
          rejectedAnswer: { text: "x", reason: "Kural dışı" },
        },
      ],
      totalPages: 1,
    })
    const question = remoteQuestionOfTrendyol(body.content[0] as never)
    expect(question).toMatchObject({
      remoteId: "77",
      text: "Bıçak bulaşık makinesine girer mi?",
      status: "rejected",
      productMainId: "12",
      webUrl: null,
      userName: "M*** K***",
      rejectReason: "Kural dışı",
    })
    expect(JSON.stringify(question)).not.toContain("99")
  })
})

describe("marketplace settlements", () => {
  it("turns lira into kuruş once, and a price's net after commission", () => {
    expect(liraToKurus(120.1)).toBe(12010)
    expect(liraToKurus(-0.015)).toBe(-1)
    expect(netAfterCommission(12000, 21.5)).toBe(9420)
  })

  it("keeps the marketplace's money in kuruş on a Trendyol row", () => {
    const body = trendyolSettlementsSchema.parse({
      content: [
        {
          id: "s1",
          transactionDate: 1_764_000_000_000,
          transactionType: "Sale",
          barcode: "8690000000001",
          credit: 1234.56,
          debt: 0,
          commissionRate: 18,
          commissionAmount: -222.22,
          sellerRevenue: 1012.34,
          orderNumber: 10001,
          shipmentPackageId: 555,
        },
      ],
    })
    const row = remoteSettlementOfTrendyol(body.content[0] as never, "Sale")
    expect(row).toMatchObject({
      credit: 123456,
      debt: 0,
      commissionAmount: -22222,
      sellerRevenue: 101234,
      orderNumber: "10001",
      packageId: "555",
      currency: "TRY",
    })
  })

  it("sums a period and its orders from the stored rows, numeric text included", () => {
    const { totals, orders } = summarize([
      {
        transaction_type: "Sale",
        order_number: "1",
        package_id: "p1",
        transaction_at: "2026-12-01T10:00:00Z",
        payment_at: "2026-12-20T00:00:00Z",
        debt: "0",
        credit: "10000",
        commission_amount: "-1800",
        seller_revenue: "8200",
      },
      {
        transaction_type: "Discount",
        order_number: "1",
        package_id: "p1",
        transaction_at: "2026-12-01T10:00:00Z",
        payment_at: null,
        debt: 500,
        credit: 0,
        commission_amount: null,
        seller_revenue: -500,
      },
      {
        transaction_type: "Return",
        order_number: "2",
        package_id: "p2",
        transaction_at: "2026-12-02T10:00:00Z",
        payment_at: null,
        debt: "3000",
        credit: "0",
        commission_amount: "540",
        seller_revenue: "-2460",
      },
    ])
    expect(totals).toEqual({
      sales: 10000,
      returns: 3000,
      discounts: 500,
      commission: -1260,
      net: 5240,
    })
    expect(orders).toHaveLength(2)
    expect(orders[0]).toMatchObject({ order_number: "1", net: 7700, rows: 2 })
    expect(orders[0]?.payment_at).toBe("2026-12-20T00:00:00.000Z")
  })
})
