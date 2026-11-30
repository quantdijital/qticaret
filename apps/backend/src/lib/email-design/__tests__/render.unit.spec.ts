import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import { designMjml } from "../mjml"
import type { DesignInput } from "../mjml"
import { GMAIL_CLIP_BYTES, renderDesign } from "../render"
import { resolveDesign, socialLinks } from "../resolve"
import type { DesignLookups } from "../resolve"
import { emailDesign, ensureFooter } from "../schema"
import { UNSUBSCRIBE_SLOT, withName, withUnsubscribe } from "../slots"

const PRODUCT = "prod_01JABCDEFGHJKMNPQRSTVWXYZ0"
const GONE = "prod_01JABCDEFGHJKMNPQRSTVWXYZ9"
const PROMO = "promo_01JABCDEFGHJKMNPQRSTVWXYZ0"

const brand = emailBrandOf(
  {
    shopName: "Örnek <Mağaza>",
    logoUrl: null,
    color: "#2f6feb",
    contactEmail: "destek@magaza.example",
    contactPhone: null,
  },
  EMAIL_DESIGN_DEFAULTS
)

const lookups: DesignLookups = {
  link: (href) => (href.startsWith("/") ? `https://magaza.example${href}?utm_campaign=kis` : href),
  fill: (text) => text.replace("{telefon}", "0212 000 00 00"),
  products: new Map([
    [
      PRODUCT,
      {
        title: "Şef bıçağı",
        url: "https://magaza.example/urun/sef?utm_campaign=kis",
        image: "https://cdn.example/sef.jpg",
        price: "₺1.250",
        before: "₺1.500",
      },
    ],
  ]),
  coupons: new Map([[PROMO, "KIS20"]]),
  social: socialLinks(["https://www.instagram.com/magaza", "http://insecure.example/x"]),
  couponLabel: "İndirim kodu",
}

const design = ensureFooter(
  emailDesign.parse({
    type: "email",
    version: 1,
    blocks: [
      { kind: "header", id: "head1" },
      { kind: "heading", id: "ttl1", text: "<script>alert(1)</script> {ad}" },
      {
        kind: "text",
        id: "txt1",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Ara: {telefon} " },
                { type: "text", text: "kalın", marks: [{ type: "bold" }] },
                {
                  type: "text",
                  text: " bağlantı",
                  marks: [{ type: "link", attrs: { href: "/kis" } }],
                },
              ],
            },
          ],
        },
      },
      { kind: "button", id: "btn1", label: 'Al "şimdi" & kazan', href: "/kis" },
      { kind: "products", id: "prd1", product_ids: [PRODUCT, GONE] },
      { kind: "coupon", id: "cpn1", promotion_id: PROMO, title: "%20 indirim" },
      { kind: "social", id: "soc1" },
    ],
  })
)

const input = (overrides: Partial<DesignInput> = {}): DesignInput => ({
  subject: "Kış <indirimi>",
  preheader: "Seçili ürünlerde %20",
  lang: "tr",
  brand,
  blocks: resolveDesign(design, lookups),
  footer: {
    lines: ["Bu e-postayı ticari ileti izniniz olduğu için aldınız.", "Örnek Ltd. · MERSİS 1"],
    unsubscribe: { label: "Bu iletileri almak istemiyorum", url: UNSUBSCRIBE_SLOT },
  },
  ...overrides,
})

describe("a block e-mail rendered (docs/27 M3)", () => {
  it("escapes everything the shop wrote: no tag of theirs reaches the HTML", async () => {
    const { html } = await renderDesign(input())
    expect(html).not.toContain("<script")
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).toContain("Al &quot;şimdi&quot; &amp; kazan")
    expect(html).toContain("Örnek &lt;Mağaza&gt;")
    expect(html).toContain("Kış &lt;indirimi&gt;")
  })

  it("draws the shop's links absolute, with the campaign's utm, and its emphasis", async () => {
    const { html } = await renderDesign(input())
    expect(html).toContain('href="https://magaza.example/kis?utm_campaign=kis"')
    expect(html).toContain("<strong>kalın</strong>")
    expect(html).toContain("0212 000 00 00")
  })

  it("shows the products with the prices read on the server; one gone is left out", async () => {
    const blocks = resolveDesign(design, lookups)
    const products = blocks.find((block) => block.kind === "products")
    expect(products).toMatchObject({ cards: [{ title: "Şef bıçağı" }] })
    const { html, text } = await renderDesign(input())
    expect(html).toContain("₺1.250")
    expect(html).toContain("₺1.500")
    expect(text).toContain("Şef bıçağı · ₺1.250")
  })

  it("leaves out a coupon whose promotion is gone, shows the code of one that is there", async () => {
    const { html } = await renderDesign(input())
    expect(html).toContain("KIS20")
    const none = resolveDesign(design, { ...lookups, coupons: new Map() })
    expect(none.some((block) => block.kind === "coupon")).toBe(false)
  })

  it("lists only the shop's https profiles", () => {
    expect(lookups.social).toEqual([
      { label: "Instagram", url: "https://www.instagram.com/magaza" },
    ])
  })

  it("always carries the footer and the recipient's way out, in the HTML and the text", async () => {
    const rendered = await renderDesign(input())
    const leave = "https://magaza.example/abonelik/cik?t=abc&x=1"
    const sent = withUnsubscribe(rendered, leave)
    expect(sent.html).toContain('href="https://magaza.example/abonelik/cik?t=abc&amp;x=1"')
    expect(sent.html).not.toContain(UNSUBSCRIBE_SLOT)
    expect(sent.text).toContain(`Bu iletileri almak istemiyorum: ${leave}`)
    expect(sent.html).toContain("MERSİS 1")
    expect(withUnsubscribe(rendered, "javascript:alert(1)").html).toContain('href="#"')
  })

  it("puts the recipient's name in escaped", async () => {
    const rendered = await renderDesign(input())
    const named = withName(rendered, "<b>Ayşe</b>")
    expect(named.html).toContain("&lt;b&gt;Ayşe&lt;/b&gt;")
    expect(named.html).not.toContain("<b>Ayşe")
    expect(named.text).toContain("<b>Ayşe</b>")
  })

  it("never draws a link that is not http(s), nor writes MJML of its own", () => {
    const mjml = designMjml(
      input({
        blocks: [
          { kind: "button", label: "x", href: "javascript:alert(1)", align: "left" },
          { kind: "image", src: "https://cdn.example/a.jpg", alt: "a", href: "data:x" },
        ],
      })
    )
    expect(mjml).not.toContain("javascript:")
    expect(mjml).not.toContain("data:x")
    expect(mjml).not.toMatch(/mj-(raw|include|font)/)
  })

  it("says when Gmail would clip it", async () => {
    const small = await renderDesign(input())
    expect(small.clipped).toBe(false)
    expect(small.bytes).toBeLessThan(GMAIL_CLIP_BYTES)
    const long = "Uzun bir paragraf. ".repeat(400)
    const big = await renderDesign(
      input({
        blocks: Array.from({ length: 20 }, () => ({
          kind: "text" as const,
          parts: [{ type: "p" as const, runs: [{ text: long }] }],
        })),
      })
    )
    expect(big.clipped).toBe(true)
  })
})
