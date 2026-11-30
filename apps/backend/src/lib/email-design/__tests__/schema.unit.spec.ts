import {
  designRefs,
  EMAIL_DESIGN_LIMITS,
  emailDesign,
  ensureFooter,
  hasContent,
  isEmailHref,
} from "../schema"

const text = (words: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: words }] }],
})

const doc = (blocks: unknown[]) => ({ type: "email", version: 1, blocks })

const PRODUCT = "prod_01JABCDEFGHJKMNPQRSTVWXYZ0"

describe("a block e-mail's document (docs/27 M3)", () => {
  it("takes every kind of block, filling the defaults", () => {
    const parsed = emailDesign.parse(
      doc([
        { kind: "header", id: "head1" },
        { kind: "heading", id: "ttl1", text: "Merhaba {ad}" },
        { kind: "text", id: "txt1", doc: text("Kış indirimi başladı.") },
        { kind: "image", id: "img1", src: "https://cdn.example/a.jpg", alt: "Bıçak seti" },
        { kind: "button", id: "btn1", label: "Alışverişe başla", href: "/koleksiyon/kis" },
        { kind: "products", id: "prd1", product_ids: [PRODUCT] },
        { kind: "coupon", id: "cpn1", promotion_id: "promo_01JABCDEFGHJKMNPQRSTVWXYZ0" },
        { kind: "divider", id: "div1" },
        { kind: "spacer", id: "spc1" },
        { kind: "social", id: "soc1" },
        { kind: "footer", id: "foot1" },
      ])
    )
    expect(parsed.blocks).toHaveLength(11)
    expect(parsed.blocks[1]).toMatchObject({ level: 1, align: "left" })
    expect(parsed.blocks[5]).toMatchObject({ columns: 2 })
    expect(hasContent(parsed)).toBe(true)
  })

  it.each([
    ["javascript:alert(1)"],
    ["JAVASCRIPT:alert(1)"],
    ["data:text/html;base64,PHNjcmlwdD4="],
    ["http://magaza.example/"],
    ["//evil.example/"],
    ["https://user:pass@evil.example/"],
    ["/yol\\geri"],
    ["https://magaza.example/‮gnp.exe"],
  ])("refuses the link %s", (href) => {
    const result = emailDesign.safeParse(
      doc([{ kind: "button", id: "btn1", label: "Tıkla", href }])
    )
    expect(result.success).toBe(false)
  })

  it("takes https and a path on the shop", () => {
    expect(isEmailHref("https://magaza.example/indirim")).toBe(true)
    expect(isEmailHref("/indirim?x=1")).toBe(true)
  })

  it("asks a picture for its words, and the media's address", () => {
    const missing = doc([{ kind: "image", id: "img1", src: "https://cdn.example/a.jpg", alt: " " }])
    expect(emailDesign.safeParse(missing).success).toBe(false)
    const elsewhere = doc([{ kind: "image", id: "img1", src: "javascript:x", alt: "a" }])
    expect(emailDesign.safeParse(elsewhere).success).toBe(false)
  })

  it("takes no HTML, no unknown field and no unknown block", () => {
    expect(
      emailDesign.safeParse(doc([{ kind: "html", id: "raw1", html: "<script>" }])).success
    ).toBe(false)
    expect(
      emailDesign.safeParse(doc([{ kind: "divider", id: "div1", style: "color:red" }])).success
    ).toBe(false)
  })

  it("keeps a text block to paragraphs and lists", () => {
    const heading = {
      type: "doc",
      content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "x" }] }],
    }
    expect(emailDesign.safeParse(doc([{ kind: "text", id: "txt1", doc: heading }])).success).toBe(
      false
    )
  })

  it("refuses a block twice and too many products", () => {
    const twice = doc([
      { kind: "divider", id: "same1" },
      { kind: "spacer", id: "same1" },
    ])
    expect(emailDesign.safeParse(twice).success).toBe(false)
    const ids = Array.from(
      { length: EMAIL_DESIGN_LIMITS.products + 1 },
      (_, at) => `prod_01JABCDEFGHJKMNPQRSTVWX${String(at).padStart(3, "0")}`
    )
    const many = doc([
      { kind: "products", id: "prd1", product_ids: ids.slice(0, 6) },
      { kind: "products", id: "prd2", product_ids: ids.slice(6, 12) },
      { kind: "products", id: "prd3", product_ids: ids.slice(12) },
    ])
    expect(emailDesign.safeParse(many).success).toBe(false)
  })

  it("always ends a marketing e-mail in its footer: added, or moved last", () => {
    const none = emailDesign.parse(doc([{ kind: "heading", id: "ttl1", text: "Merhaba" }]))
    expect(ensureFooter(none).blocks.map((each) => each.kind)).toEqual(["heading", "footer"])
    const first = emailDesign.parse(
      doc([
        { kind: "footer", id: "foot1" },
        { kind: "heading", id: "ttl1", text: "Merhaba" },
        { kind: "footer", id: "foot2" },
      ])
    )
    expect(ensureFooter(first).blocks.map((each) => each.kind)).toEqual(["heading", "footer"])
  })

  it("keeps a starter's empty product list and missing coupon, asking nothing of them", () => {
    const starter = emailDesign.parse(
      doc([
        { kind: "products", id: "prd1", product_ids: [] },
        { kind: "coupon", id: "cpn1", promotion_id: null },
      ])
    )
    expect(designRefs(starter)).toMatchObject({ products: [], promotions: [] })
  })

  it("counts a document of structure alone as empty", () => {
    const bare = emailDesign.parse(
      doc([
        { kind: "header", id: "head1" },
        { kind: "footer", id: "foot1" },
      ])
    )
    expect(hasContent(bare)).toBe(false)
  })
})
