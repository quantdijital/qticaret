import { describe, expect, it, vi } from "vitest"
import { atolyeTheme } from "@qticaret/theme-atolye"
import type { HomeSectionView } from "@qticaret/ui"
import type {
  StoreCompareTableSection,
  StoreLayoutImage,
  StoreLogoGridSection,
  StoreQuotesSection,
} from "@qticaret/types"
import { t } from "@/lib/i18n"
import { renderPage } from "@/test/theme-render"

/**
 * The marketing sections as Atölye draws them (satış sitesi planı a–d):
 * the plans line up with a "Yakında" line never ticked, the table is a
 * real table with row headers and a named scrolling region, the logo
 * wall's sliding row hides its second copy, the quotes name who said
 * them with role and company joined by a comma.
 */

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }))
vi.mock("@/lib/store-api/server", () => ({ storeGet: vi.fn() }))

const { compareView, logosView, pricingView, quotesView } = await import("@/lib/views/marketing")

const home = (section: HomeSectionView | null) => {
  expect(section).not.toBeNull()
  return renderPage(atolyeTheme, "HomePage", { view: { sections: section ? [section] : [] } })
}

const image = (name: string): StoreLayoutImage => ({
  url: `https://cdn.example/${name}.webp`,
  alt: null,
  width: 240,
  height: 80,
  derivatives: null,
})

const plan = (name: string, over = {}) => ({
  name,
  price: "₺990",
  period: "/ay",
  price_yearly: null,
  period_yearly: null,
  badge: null,
  description: null,
  features: [
    { text: "Sınırsız ürün", soon: false },
    { text: "Yapay zekâ ile ürün metni", soon: true },
  ],
  link: null,
  highlighted: false,
  ...over,
})

describe("Atölye's marketing sections", () => {
  it("draws the plans with the highlighted one named and a soon line badged, not ticked", () => {
    const html = home(
      pricingView(
        {
          id: "planlar01",
          type: "pricing_plans",
          title: "Paketler",
          intro: null,
          plans: [plan("Mağaza"), plan("Büyüme", { highlighted: true, badge: "En çok seçilen" })],
        },
        t
      )
    )
    expect(html).toContain('data-pricing=""')
    expect(html).toContain(`Büyüme, ${t("marketing.highlighted")}`)
    expect(html).toContain(t("marketing.soon"))
    expect(html.match(/data-soon=""/g)).toHaveLength(2)
  })

  it("draws the table with row headers, group headers and a named scrolling region", () => {
    const html = home(
      compareView(
        {
          id: "tablo01",
          type: "compare_table",
          title: "Karşılaştırma",
          intro: null,
          columns: [
            { name: "Biz", highlighted: true },
            { name: "Diğerleri", highlighted: false },
          ],
          groups: [
            {
              title: "Satış",
              rows: [
                {
                  label: "Kupon",
                  hint: null,
                  cells: [{ kind: "yes" }, { kind: "no" }],
                },
                { label: "Destek", hint: "Hafta içi", cells: [{ kind: "text", text: "7/24" }] },
              ],
            },
          ],
        } as unknown as StoreCompareTableSection,
        t
      )
    )
    expect(html).toContain("<table")
    expect(html).toContain('scope="rowgroup"')
    expect(html.match(/scope="row"/g)).toHaveLength(2)
    expect(html).toContain(`aria-label="${t("marketing.compare_scroll")}"`)
    expect(html).toContain(t("marketing.cell_yes"))
    expect(html).toContain(t("marketing.cell_no"))
    expect(html).toContain("7/24")
  })

  it("slides the logo wall with a hidden, inert second copy and a pause button", () => {
    const section = {
      id: "logolar01",
      type: "logo_grid",
      variant: "marquee",
      title: null,
      intro: null,
      items: [
        { image: image("a"), name: "Atlas", link: null },
        { image: image("b"), name: "Bora", link: null },
      ],
    } as unknown as StoreLogoGridSection
    const html = home(logosView(section, t))
    expect(html).toContain('data-logo-marquee=""')
    expect(html).toMatch(/data-loop="" aria-hidden="true" inert=""/)
    expect(html).toContain(`aria-label="${t("marketing.logos_pause")}"`)
    expect(html).toContain(`aria-label="${t("marketing.logos_label")}"`)
    const grid = home(logosView({ ...section, variant: "grid" }, t))
    expect(grid).toContain('data-columns="5"')
    expect(grid).not.toContain("data-loop")
  })

  it("names who said a quote, role and company joined by a comma, initials without a photo", () => {
    const html = home(
      quotesView(
        {
          id: "alintilar01",
          type: "quotes",
          title: "Mağazalar ne diyor",
          intro: null,
          items: [
            {
              text: "Kurulum bir öğleden sonra sürdü.",
              name: "Ayşe Yılmaz",
              role: "Kurucu",
              company: "Atlas Bıçak",
              photo: null,
              logo: null,
            },
            {
              text: "Kargo entegrasyonu ilk gün çalıştı.",
              name: "Mert Kaya",
              role: null,
              company: "Bora",
              photo: null,
              logo: null,
            },
          ],
        } as unknown as StoreQuotesSection,
        t
      )
    )
    expect(html).toContain("<blockquote")
    expect(html).toContain("Kurucu, Atlas Bıçak")
    expect(html).toContain(">AY<")
    expect(html).toContain('data-lead=""')
    expect(html).not.toContain("·")
  })
})
