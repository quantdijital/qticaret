import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import { emptyStrip, markAttr, markClass, withBlockMarks } from "../marks"
import { designMjml } from "../mjml"
import type { ResolvedBlock } from "../mjml"
import { renderDesign } from "../render"
import { resolveDesign } from "../resolve"
import type { DesignLookups } from "../resolve"
import { emailDesign, ensureFooter } from "../schema"

const brand = emailBrandOf(
  {
    shopName: "Örnek",
    logoUrl: null,
    color: "#2f6feb",
    contactEmail: null,
    contactPhone: null,
  },
  EMAIL_DESIGN_DEFAULTS
)

const lookups: DesignLookups = {
  link: (href) => `https://magaza.example${href}`,
  fill: (text) => text,
  products: new Map(),
  coupons: new Map(),
  social: [],
  couponLabel: "Kod",
}

const design = ensureFooter(
  emailDesign.parse({
    type: "email",
    version: 1,
    blocks: [
      { kind: "header", id: "head1" },
      { kind: "heading", id: "ttl1", text: "Kış" },
      // Draws nothing: no products are found
      { kind: "products", id: "prd1", product_ids: ["prod_01JABCDEFGHJKMNPQRSTVWXYZ9"] },
    ],
  })
)

const render = () =>
  renderDesign({
    subject: "Kış",
    preheader: "",
    lang: "tr",
    brand,
    blocks: resolveDesign(design, lookups),
    footer: { lines: [], unsubscribe: null },
  })

describe("the canvas's block marks (docs/27 M3)", () => {
  it("never reach a send", async () => {
    const { html } = await render()
    expect(html).not.toContain("qtb-")
    expect(html).not.toContain("qte")
  })

  it("mark every block's sections in the preview, an empty block with a strip", async () => {
    const { html } = await withBlockMarks(render)
    expect(html).toContain('class="qtb-head1"')
    expect(html).toContain('class="qtb-ttl1"')
    expect(html).toContain('class="qtb-footer"')
    expect(html).toContain('class="qtb-prd1 qte"')
  })

  it("keeps a mark a class name, whatever the id", () => {
    expect(markClass('a"b<c1')).toBe("qtb-abc1")
    expect(markAttr('x"1')).toBe(' css-class="qtb-x1"')
    expect(markAttr("x1", true)).toBe(' css-class="qtb-x1 qte"')
    expect(markAttr(undefined)).toBe("")
    expect(emptyStrip("x1")).toMatch(/^<mj-section css-class="qtb-x1 qte" /)
  })

  it("leave an HTML block's code as it is and mark only the real sections", () => {
    const withHtml = ensureFooter(
      emailDesign.parse({
        type: "email",
        version: 1,
        blocks: [
          {
            kind: "html",
            id: "raw1",
            code: '<p title="<mj-section x">a <mj-section b</p><p title="ok">c</p>',
          },
        ],
      })
    )
    const blocks = resolveDesign(withHtml, lookups)
    const input = { subject: "S", preheader: "", lang: "tr", brand, blocks }
    const footer = { lines: [], unsubscribe: null }
    const plain = designMjml({ ...input, footer })
    const marked = withBlockMarks(() =>
      designMjml({ ...input, blocks: resolveDesign(withHtml, lookups), footer })
    )
    const html = blocks.find((block) => block.kind === "html")
    if (html?.kind !== "html") throw new Error("the HTML block is drawn")
    // Cleaned once: the stray text stays text, and passes through the marks verbatim
    expect(html.html).not.toMatch(/<mj-section/)
    expect(marked).toContain(html.html)
    // One class per drawn section (HTML block, footer), none inside the code
    expect(marked.match(/css-class="qtb-/g)).toHaveLength(2)
    expect(marked.replace(/ css-class="qtb-[a-z0-9]+"/g, "")).toBe(plain)
  })

  it("never patch a section-like text inside the code", () => {
    const blocks: ResolvedBlock[] = [
      {
        kind: "html",
        html: '<p title="<mj-section x">&lt;mj-section y</p>',
        text: "",
        mark: "raw1",
      },
    ]
    const marked = withBlockMarks(() =>
      designMjml({
        subject: "S",
        preheader: "",
        lang: "tr",
        brand,
        blocks,
        footer: { lines: [], unsubscribe: null },
      })
    )
    expect(marked).toContain('<p title="<mj-section x">&lt;mj-section y</p>')
    expect(marked.match(/css-class=/g)).toHaveLength(1)
  })
})
