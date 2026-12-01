import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type {
  AnySection,
  CompareTableSection,
  LogoGridSection,
  PricingPlansSection,
  QuotesSection,
} from "@/features/storefront/api/layout"
import { sectionProblems } from "@/features/storefront/layout/problems"
import { HOME_TYPES, PAGE_TYPES, newHomeSection } from "@/features/storefront/layout/sections"
import { SectionPanel } from "../section-panel"
import { contentFields } from "./content-registry"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: vi.fn() }, admin: {} } }))

/** A section's panel as the editor holds it: every change kept. */
function renderPanel(section: AnySection) {
  const changes: AnySection[] = []
  function Holder() {
    const [value, setValue] = useState(section)
    return (
      <SectionPanel
        section={value}
        group="home"
        problems={sectionProblems(value)}
        canDuplicate
        onChange={(next) => {
          changes.push(next)
          setValue(next)
        }}
        onPlace={vi.fn()}
        onBack={vi.fn()}
        onDuplicate={vi.fn()}
        onRemove={vi.fn()}
        badges={[]}
        onBadges={vi.fn()}
      />
    )
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <Holder />
    </QueryClientProvider>
  )
  return changes
}

const keys = (section: AnySection) => contentFields(section).map((field) => field.key)

/** satış sitesi planı a–d: the marketing sections in the chooser, their problems and settings. */
describe("the marketing sections", () => {
  it("are offered on the home page and the content pages, their rows empty to write", () => {
    for (const type of ["pricing_plans", "compare_table", "logo_grid", "quotes"] as const) {
      expect(HOME_TYPES).toContain(type)
      expect(PAGE_TYPES).toContain(type)
    }
    const plans = newHomeSection("pricing_plans", "planlar001") as PricingPlansSection
    expect(plans.plans.map((plan) => plan.highlighted)).toEqual([false, true, false])
    expect(sectionProblems(plans)).toMatchObject({
      "plans.0.name": "required",
      "plans.0.price": "required",
    })
    const logos = newHomeSection("logo_grid", "logolar001") as LogoGridSection
    expect(sectionProblems(logos)).toMatchObject({
      "items.0.image": "imageRequired",
      "items.0.name": "required",
    })
    const quotes = newHomeSection("quotes", "sozler0001") as QuotesSection
    expect(sectionProblems(quotes)).toMatchObject({ "items.2.text": "required" })
  })

  it("asks for a text cell's words and nothing for yes, no or soon", () => {
    const table = newHomeSection("compare_table", "tablo00001") as CompareTableSection
    const filled: CompareTableSection = {
      ...table,
      columns: [
        { name: "Biz", highlighted: true },
        { name: "Diğerleri", highlighted: false },
      ],
      groups: [
        {
          title: null,
          rows: [
            {
              label: "Destek",
              hint: null,
              cells: [
                { kind: "text", text: "" },
                { kind: "soon", text: null },
              ],
            },
          ],
        },
      ],
    }
    expect(sectionProblems(filled)).toEqual({ "groups.0.rows.0.cells.0": "required" })
  })

  it("lists only the settings the variant draws in the settings search", () => {
    const logos = newHomeSection("logo_grid", "logolar001") as LogoGridSection
    expect(keys(logos)).toContain("logos_columns")
    expect(keys(logos)).not.toContain("logos_speed")
    expect(keys({ ...logos, variant: "marquee" })).toContain("logos_speed")
    const plans = newHomeSection("pricing_plans", "planlar001") as PricingPlansSection
    expect(keys(plans)).not.toContain("pricing_start")
    expect(keys({ ...plans, period_toggle: "on" })).toContain("pricing_start")
    const quotes = newHomeSection("quotes", "sozler0001") as QuotesSection
    expect(keys(quotes)).toEqual(["quotes_columns", "quotes_lead", "quotes_frame"])
  })
})

describe("the comparison table's form", () => {
  it("adds an answer to every row when a column is added", async () => {
    const user = userEvent.setup()
    const changes = renderPanel(newHomeSection("compare_table", "tablo00001"))
    await user.click(screen.getByRole("button", { name: "Sütun ekle" }))
    const last = changes.at(-1) as CompareTableSection
    expect(last.columns).toHaveLength(3)
    expect(last.groups[0]?.rows[0]?.cells).toEqual([
      { kind: "yes", text: null },
      { kind: "no", text: null },
      { kind: "no", text: null },
    ])
  })
})
