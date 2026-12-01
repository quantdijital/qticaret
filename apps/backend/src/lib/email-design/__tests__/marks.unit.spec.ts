import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import { markClass, markMjml, withBlockMarks } from "../marks"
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
    expect(markMjml("", "x1")).toContain('css-class="qtb-x1 qte"')
    expect(markMjml('<mj-section a="1"></mj-section><mj-section b="2">', "y2")).toBe(
      '<mj-section css-class="qtb-y2" a="1"></mj-section><mj-section css-class="qtb-y2" b="2">'
    )
  })
})
