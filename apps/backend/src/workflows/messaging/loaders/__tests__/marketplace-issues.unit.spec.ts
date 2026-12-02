import { MESSAGE_TEMPLATES } from "../../../../lib/messaging/templates"
import { linesOf, loadStaffMarketplaceIssues } from "../marketplace-issues"

const brand = {
  shopName: "Örnek Mağaza",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "destek@magaza.example",
  contactPhone: "+905321234567",
  storefrontUrl: "https://magaza.example",
}

const varsOf = <V>(loaded: { vars: V } | null): V => {
  if (!loaded) {
    throw new Error("nothing loaded")
  }
  return loaded.vars
}

/** pazaryeri-standardi §3: one grouped e-mail per channel, kind and hour, or a daily summary. */
describe("the marketplace issues e-mail", () => {
  it("reads only known kinds and whole counts from its rows", () => {
    expect(
      linesOf("Trendyol|listing_rejected|3;N11|bogus|2;N11|oversold|x;N11|oversold|1")
    ).toEqual([
      { channel: "Trendyol", trigger: "listing_rejected", count: 3 },
      { channel: "N11", trigger: "oversold", count: 1 },
    ])
    expect(linesOf(undefined)).toEqual([])
  })

  it("sends nothing without a row", async () => {
    await expect(
      loadStaffMarketplaceIssues({ resolve: jest.fn() }, "k", { lines: "" })
    ).resolves.toBeNull()
  })

  it("names the channel and our summary, and quotes the marketplace as it came", async () => {
    const loaded = await loadStaffMarketplaceIssues({ resolve: jest.fn() }, "k", {
      digest: "0",
      channel: "Trendyol",
      lines: "Trendyol|listing_rejected|3",
      remote_text: "Görsel en az 1200 piksel olmalı.",
    })
    const mail = MESSAGE_TEMPLATES["staff.marketplace_issues"].email?.(varsOf(loaded), brand)

    expect(mail?.subject).toBe("Trendyol: Ürün reddedildi")
    expect(mail?.text).toContain("3 kayıt")
    expect(mail?.text).toContain("Pazaryerinin açıklaması: Görsel en az 1200 piksel olmalı.")
  })

  it("sums up a day across channels", async () => {
    const loaded = await loadStaffMarketplaceIssues({ resolve: jest.fn() }, "digest:2026-12-01", {
      digest: "1",
      lines: "Trendyol|listing_rejected|3;N11|stock_price_failed|1",
    })
    const mail = MESSAGE_TEMPLATES["staff.marketplace_issues"].email?.(varsOf(loaded), brand)

    expect(mail?.subject).toBe("Pazaryeri sorunları: günlük özet")
    expect(mail?.text).toContain("N11: Stok ya da fiyat gönderilemedi")
  })
})
