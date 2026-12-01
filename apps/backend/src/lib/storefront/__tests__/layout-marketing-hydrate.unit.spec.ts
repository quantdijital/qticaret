import type { MedusaContainer } from "@medusajs/framework/types"
import { imagesOf, linksOf } from "../../../workflows/storefront/layout-check"
import { hydrateSection } from "../../../workflows/storefront/layout-hydrate"
import type { HydrateContext } from "../../../workflows/storefront/layout-hydrate"
import type { BodySection } from "../layout"
import { pricingPlans } from "../sections/pricing-plans"
import { compareTable } from "../sections/compare-table"
import { logoGrid } from "../sections/logo-grid"
import { quotes } from "../sections/quotes"
import { posts } from "../sections/posts"

const URL = "https://cdn.example.com/media/marka"
const values = {
  mağaza_adı: "Q-Ticaret",
  telefon: null,
  e_posta: null,
  adres: null,
  whatsapp: null,
  ücretsiz_kargo_eşiği: null,
  hazırlama_süresi: null,
  kargo_süresi: null,
  iade_süresi: "14",
}
const demo = { kind: "system", target: "shop", label: "Demo mağazayı gez" } as const
const placed = { ...demo, path: null }
const listTerms = jest.fn()
const container = {
  resolve: () => ({ listContentTerms: listTerms }),
} as unknown as MedusaContainer
const context = (links = new Map<unknown, unknown>()) =>
  ({ values, images: new Map(), links, container }) as unknown as HydrateContext

describe("the marketing sections on the storefront (satış sitesi planı)", () => {
  it("prints the plans with the shop's words filled and each button placed", async () => {
    const section = pricingPlans.parse({
      id: "fiyat01",
      type: "pricing_plans",
      variant: "columns",
      title: "Paketler",
      plans: [
        {
          name: "Mağaza",
          price: "2.490 ₺",
          price_yearly: "1.990 ₺",
          period: "/ay",
          features: [{ text: "{mağaza_adı} desteği" }, { text: "SMS", soon: true }],
          link: demo,
          highlighted: true,
        },
      ],
      period_toggle: "on",
    })
    expect(linksOf(section as BodySection)).toEqual([demo])
    const shown = await hydrateSection(
      section,
      context(new Map([[section.plans[0]?.link, placed]]))
    )
    expect(shown).toMatchObject({
      id: "fiyat01",
      type: "pricing_plans",
      variant: "columns",
      title: "Paketler",
      period_toggle: "on",
      plans: [
        {
          name: "Mağaza",
          price: "2.490 ₺",
          price_yearly: "1.990 ₺",
          period: "/ay",
          period_yearly: null,
          features: [
            { text: "Q-Ticaret desteği", soon: false },
            { text: "SMS", soon: true },
          ],
          link: placed,
          highlighted: true,
        },
      ],
    })
  })

  it("prints the table's rows filled and its cells as saved", async () => {
    const section = compareTable.parse({
      id: "kiyas01",
      type: "compare_table",
      columns: [{ name: "Biz" }, { name: "Onlar", highlighted: true }],
      groups: [
        {
          rows: [{ label: "{mağaza_adı} ile taşıma", cells: [{ kind: "yes" }, { kind: "no" }] }],
        },
      ],
    })
    expect(await hydrateSection(section, context())).toMatchObject({
      columns: [
        { name: "Biz", highlighted: false },
        { name: "Onlar", highlighted: true },
      ],
      groups: [
        {
          title: null,
          rows: [
            {
              label: "Q-Ticaret ile taşıma",
              hint: null,
              cells: [
                { kind: "yes", text: null },
                { kind: "no", text: null },
              ],
            },
          ],
        },
      ],
      sticky_head: "on",
    })
  })

  it("names the wall's and the quotes' pictures, and prints them with their sizes", async () => {
    const wall = logoGrid.parse({
      id: "logolar01",
      type: "logo_grid",
      variant: "marquee",
      items: [
        { image: { url: `${URL}-1.png` }, name: "Bir" },
        { image: { url: `${URL}-2.png` }, name: "İki", link: demo },
      ],
    })
    expect(imagesOf(wall as BodySection)).toEqual([`${URL}-1.png`, `${URL}-2.png`])
    expect(linksOf(wall as BodySection)).toEqual([demo])
    expect(await hydrateSection(wall, context())).toMatchObject({
      variant: "marquee",
      items: [
        { image: { url: `${URL}-1.png`, alt: null, width: null }, name: "Bir", link: null },
        { name: "İki", link: null },
      ],
      speed: "medium",
    })

    const said = quotes.parse({
      id: "alinti01",
      type: "quotes",
      variant: "carousel",
      items: [{ text: "Çok hızlı.", name: "Ayşe", photo: { url: `${URL}-yuz.jpg` } }],
    })
    expect(imagesOf(said as BodySection)).toEqual([`${URL}-yuz.jpg`])
    const shown = await hydrateSection(said, context())
    expect(shown).toMatchObject({
      variant: "carousel",
      items: [{ text: "Çok hızlı.", name: "Ayşe", photo: { url: `${URL}-yuz.jpg` }, logo: null }],
    })
    expect(shown).toHaveProperty("scroller")
    expect(shown).not.toHaveProperty("lead")
  })

  it("prints the posts' category by its handle only while it exists", async () => {
    const section = posts.parse({ id: "vaka01", type: "posts", post_category_id: "cterm_01KREF" })
    listTerms.mockResolvedValueOnce([{ handle: "referanslar" }])
    expect(await hydrateSection(section, context())).toMatchObject({
      post_category: "referanslar",
    })
    expect(listTerms).toHaveBeenCalledWith(
      { id: "cterm_01KREF", kind: "category", source_id: null },
      { select: ["handle"], take: 1 }
    )
    listTerms.mockResolvedValueOnce([])
    expect(await hydrateSection(section, context())).not.toHaveProperty("post_category")
    const plain = posts.parse({ id: "yazi01", type: "posts" })
    listTerms.mockClear()
    expect(await hydrateSection(plain, context())).not.toHaveProperty("post_category")
    expect(listTerms).not.toHaveBeenCalled()
  })
})
