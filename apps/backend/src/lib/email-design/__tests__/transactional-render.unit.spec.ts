import { fillTemplateText, tokenValues } from "../../messaging/editable/texts"
import { withMessageLocale } from "../../messaging/locale"
import { MESSAGE_TEMPLATES } from "../../messaging/templates"
import type { Brand, OrderVars } from "../../messaging/templates"
import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import { socialLinks } from "../resolve"
import {
  renderTransactional,
  transactionalBlocks,
  transactionalLink,
} from "../transactional-render"
import { parseTransactionalDesign, starterDesign } from "../transactional"

/**
 * docs/27 M3 (transactional bodies): a laid-out order e-mail draws the
 * template's own parts (its lines and amounts, from the order, never from
 * the layout) where the shop put them, with the shop's blocks around them,
 * every value escaped, and no way out in the footer.
 */

const brand: Brand = {
  shopName: "Örnek <Mağaza>",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "destek@magaza.example",
  contactPhone: null,
  storefrontUrl: "https://magaza.example",
}

const template = MESSAGE_TEMPLATES["order.placed"]
const body = template.body
const edit = template.editable
if (!body || !edit) {
  throw new Error("order.placed has parts")
}

const vars: OrderVars = {
  ...template.sample,
  items: [{ title: "<b>Şef</b> bıçağı", detail: null, quantity: 1, total: "₺1.250,00" }],
  payment: "card",
  bank: null,
  orderUrl: "https://magaza.example/siparis/1",
}

const doc = parseTransactionalDesign(
  {
    type: "email",
    version: 1,
    blocks: [
      { kind: "header", id: "header" },
      { kind: "system", id: "sum1", part: "order_summary" },
      { kind: "heading", id: "own1", text: "Merhaba {müşteri_adı} <script>" },
      { kind: "button", id: "btn1", label: "Mağazaya dön", href: "/kategoriler" },
      { kind: "system", id: "msg1", part: "message" },
      { kind: "system", id: "pay1", part: "payment" },
      { kind: "system", id: "lnk1", part: "order_link" },
      { kind: "social", id: "soc1" },
      { kind: "footer", id: "footer" },
    ],
  },
  body.names
)

const lookups = {
  link: (href: string) => transactionalLink(href, brand.storefrontUrl),
  fill: (text: string) => fillTemplateText(text, tokenValues(edit, vars, brand)),
  social: socialLinks(["https://www.instagram.com/magaza"]),
}

const render = () =>
  renderTransactional({
    doc,
    built: body.build(vars, brand),
    brand: emailBrandOf({ ...brand }, EMAIL_DESIGN_DEFAULTS),
    lookups,
    lang: "tr",
  })

describe("a laid-out order e-mail", () => {
  it("draws the parts where the shop put them, the summary before the words", async () => {
    const { html, text } = await render()
    expect(html.indexOf("&lt;b&gt;Şef&lt;/b&gt; bıçağı")).toBeGreaterThan(0)
    expect(html.indexOf("₺1.250,00")).toBeLessThan(html.indexOf("<h1"))
    expect(text.indexOf("₺1.250,00")).toBeLessThan(text.indexOf("Mağazaya dön"))
  })

  it("fills the template's tokens in the shop's blocks, escaped", async () => {
    const { html } = await render()
    expect(html).toContain("Merhaba Ayşe &lt;script&gt;")
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<b>Şef</b>")
  })

  it("makes a shop path a storefront link and keeps the order's own link", async () => {
    const { html } = await render()
    expect(html).toContain('href="https://magaza.example/kategoriler"')
    expect(html).toContain('href="https://magaza.example/siparis/1"')
  })

  it("says why the message came and offers no way out", async () => {
    const { html, text } = await render()
    expect(text).toContain("Örnek <Mağaza>")
    expect(html).not.toMatch(/abonelik|unsubscribe/i)
    expect(text).not.toMatch(/abonelik|unsubscribe/i)
  })

  it("draws nothing for a part with nothing to say this time (card payment)", () => {
    const blocks = transactionalBlocks(doc, body.build(vars, brand), lookups)
    const payment = blocks.find((each) => each.kind === "classic" && each.blocks.length === 0)
    expect(payment).toBeDefined()
  })

  it("speaks the send's language in its parts", async () => {
    const english = await withMessageLocale("en", () =>
      renderTransactional({
        doc,
        built: body.build(vars, brand),
        brand: emailBrandOf({ ...brand }, EMAIL_DESIGN_DEFAULTS),
        lookups,
        lang: "en",
      })
    )
    expect(english.html).toContain('lang="en"')
    expect(english.subject).not.toBe((await render()).subject)
  })

  it("starts from today's e-mail: the starter layout carries every part", async () => {
    const starter = parseTransactionalDesign(starterDesign(body.names), body.names)
    const rendered = await renderTransactional({
      doc: starter,
      built: body.build(template.sample, brand),
      brand: emailBrandOf({ ...brand }, EMAIL_DESIGN_DEFAULTS),
      lookups,
      lang: "tr",
    })
    const classic = template.email?.(template.sample, brand)
    for (const line of (classic?.text ?? "").split("\n\n").slice(0, -2)) {
      expect(rendered.text).toContain(line)
    }
  })
})

describe("transactionalLink", () => {
  it("leaves https, makes a path absolute, drops a path while there is no host", () => {
    expect(transactionalLink("https://x.example/a", null)).toBe("https://x.example/a")
    expect(transactionalLink("/a", "https://m.example/")).toBe("https://m.example/a")
    expect(transactionalLink("/a", null)).toBeNull()
    expect(transactionalLink("/{müşteri_adı}", "https://m.example")).toBeNull()
    expect(transactionalLink("http://plain.example", null)).toBeNull()
  })
})
