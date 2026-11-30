import { campaignTexts, withCampaignTexts } from "../translate-texts"

const para = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

const design = {
  type: "email",
  version: 1,
  blocks: [
    { kind: "header", id: "h", align: "center" },
    { kind: "heading", id: "a", text: "Kış indirimi", level: 1, align: "left" },
    { kind: "text", id: "b", doc: para("Merhaba {ad}, fırsatlar başladı.") },
    { kind: "button", id: "c", label: "Alışverişe başla", href: "/", align: "center" },
    { kind: "coupon", id: "d", promotion_id: "promo_1", title: "Kodunuz", note: null },
    { kind: "footer", id: "f" },
  ],
}

describe("a campaign's words for the AI translation (docs/27 M3)", () => {
  it("sends the subject, preview line and the body's texts in order, blanks left out", () => {
    expect(campaignTexts({ subject: "Kış", preheader: " ", body: design })).toEqual([
      "Kış",
      "Kış indirimi",
      "Merhaba {ad}, fırsatlar başladı.",
      "Alışverişe başla",
      "Kodunuz",
    ])
  })

  it("puts the translation back into a copy, the structure the source's", () => {
    const source = { subject: "Kış", preheader: null, body: design }
    const out = withCampaignTexts(source, [
      "Winter",
      "Winter sale",
      "Hello {ad}, the deals are on.",
      "Start shopping",
      "Your code",
    ])
    expect(out.subject).toBe("Winter")
    expect(out.preheader).toBeNull()
    const blocks = (out.body as typeof design).blocks
    expect(blocks[1]).toMatchObject({ text: "Winter sale", level: 1 })
    expect(blocks[2]).toMatchObject({ doc: para("Hello {ad}, the deals are on.") })
    expect(blocks[3]).toMatchObject({ label: "Start shopping", href: "/" })
    expect(blocks[4]).toMatchObject({ title: "Your code", note: null, promotion_id: "promo_1" })
    expect(design.blocks[1]).toMatchObject({ text: "Kış indirimi" })
  })

  it("takes the older document body too", () => {
    const source = { subject: "Konu", preheader: null, body: para("Metin") }
    expect(campaignTexts(source)).toEqual(["Konu", "Metin"])
    expect(withCampaignTexts(source, ["Subject", "Text"]).body).toEqual(para("Text"))
  })
})
