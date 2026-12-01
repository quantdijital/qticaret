import path from "node:path"
import { layoutDocument } from "../layout"
import { PRICING_DEFAULTS, PRICING_LIMITS, PRICING_SETTINGS } from "../sections/pricing-plans"
import {
  COMPARE_CELLS,
  COMPARE_DEFAULTS,
  COMPARE_LIMITS,
  COMPARE_SETTINGS,
} from "../sections/compare-table"
import { LOGO_GRID_DEFAULTS, LOGO_GRID_LIMITS, LOGO_GRID_SETTINGS } from "../sections/logo-grid"
import { QUOTES_DEFAULTS, QUOTES_LIMITS, QUOTES_SETTINGS } from "../sections/quotes"
import { CONTENT_PAGE_SECTION_TYPES } from "../layout-pages"
import { storedSection } from "../sections/stored"

// The contract's own files (`@qticaret/types`), through jest: the package is ESM for tsc here
const contract = (file: string) =>
  jest.requireActual<Record<string, unknown>>(
    path.resolve(__dirname, `../../../../../../packages/types/src/store/${file}.ts`)
  )

const ALWAYS = { visible: true, starts_at: null, ends_at: null, device: "all" }
const PAGE = "cnt_01KPRICING00000000000000"
const URL = "https://cdn.example.com/media/marka"
const INVALID = ["storefront_layout.section_invalid"]

const plan = (name: string, more: Record<string, unknown> = {}) => ({
  name,
  price: "2.490 ₺",
  ...more,
})
const pricing = (more: Record<string, unknown> = {}) => ({
  id: "fiyat01",
  type: "pricing_plans",
  plans: [plan("Mağaza"), plan("Büyüme")],
  ...more,
})
const yes = { kind: "yes", text: null }
const table = (more: Record<string, unknown> = {}) => ({
  id: "kiyas01",
  type: "compare_table",
  columns: [{ name: "Mağaza" }, { name: "Büyüme" }],
  groups: [{ title: "Satış", rows: [{ label: "Kupon", cells: [yes, { kind: "soon" }] }] }],
  ...more,
})
const mark = (n: number) => ({
  image: { url: `${URL}-${String(n)}.png` },
  name: `Marka ${String(n)}`,
})
const logos = (more: Record<string, unknown> = {}) => ({
  id: "logolar01",
  type: "logo_grid",
  items: [mark(1), mark(2)],
  ...more,
})
const quote = { text: "Taşıma bir haftada bitti.", name: "Ayşe Yılmaz" }
const quotes = (more: Record<string, unknown> = {}) => ({
  id: "alinti01",
  type: "quotes",
  items: [quote],
  ...more,
})
const issues = (doc: Record<string, unknown>) =>
  layoutDocument.safeParse(doc).error?.issues.map((issue) => issue.message) ?? []

describe("the marketing sections' contract mirrors (satış sitesi planı)", () => {
  it("keeps every list equal to the contract's: a step goes there first", () => {
    expect(PRICING_SETTINGS).toEqual(contract("section-pricing")["PRICING_SETTINGS"])
    expect(PRICING_DEFAULTS).toEqual(contract("section-pricing")["PRICING_DEFAULTS"])
    expect(PRICING_LIMITS).toEqual(contract("section-pricing")["PRICING_LIMITS"])
    expect(COMPARE_SETTINGS).toEqual(contract("section-compare")["COMPARE_SETTINGS"])
    expect(COMPARE_DEFAULTS).toEqual(contract("section-compare")["COMPARE_DEFAULTS"])
    expect(COMPARE_LIMITS).toEqual(contract("section-compare")["COMPARE_LIMITS"])
    expect(COMPARE_CELLS).toEqual(contract("section-compare")["COMPARE_CELLS"])
    expect(LOGO_GRID_SETTINGS).toEqual(contract("section-logos")["LOGO_GRID_SETTINGS"])
    expect(LOGO_GRID_DEFAULTS).toEqual(contract("section-logos")["LOGO_GRID_DEFAULTS"])
    expect(LOGO_GRID_LIMITS).toEqual(contract("section-logos")["LOGO_GRID_LIMITS"])
    expect(QUOTES_SETTINGS).toEqual(contract("section-quotes")["QUOTES_SETTINGS"])
    expect(QUOTES_DEFAULTS).toEqual(contract("section-quotes")["QUOTES_DEFAULTS"])
    expect(QUOTES_LIMITS).toEqual(contract("section-quotes")["QUOTES_LIMITS"])
    for (const type of ["pricing_plans", "compare_table", "logo_grid", "quotes"]) {
      expect(CONTENT_PAGE_SECTION_TYPES).toContain(type)
    }
  })
})

describe("the plans (pricing_plans)", () => {
  it("takes new plans with their defaults on the home page and a content page", () => {
    const doc = layoutDocument.parse({
      home: [pricing()],
      pages: [{ page_id: PAGE, sections: [pricing({ id: "fiyat02" })] }],
    })
    expect(doc.home[0]).toMatchObject({
      ...ALWAYS,
      variant: "cards",
      title: null,
      intro: null,
      eyebrow: null,
      toggle_note: null,
      footnote: null,
      ...PRICING_DEFAULTS,
    })
    expect(doc.home[0]).toMatchObject({
      plans: [
        {
          name: "Mağaza",
          price: "2.490 ₺",
          period: null,
          price_yearly: null,
          features: [],
          link: null,
          highlighted: false,
        },
        { name: "Büyüme" },
      ],
    })
    expect(doc.pages[0]?.sections[0]).toMatchObject({ type: "pricing_plans", variant: "cards" })
  })

  it("marks a feature not there yet as soon, and keeps it", () => {
    const doc = layoutDocument.parse({
      home: [pricing({ plans: [plan("Mağaza", { features: [{ text: "SMS", soon: true }] })] })],
    })
    expect(doc.home[0]).toMatchObject({ plans: [{ features: [{ text: "SMS", soon: true }] }] })
  })

  it("refuses two highlighted plans, five plans, an unknown variant or step", () => {
    const lit = plan("Mağaza", { highlighted: true })
    expect(issues({ home: [pricing({ plans: [lit, lit] })] })).toEqual(INVALID)
    expect(issues({ home: [pricing({ plans: [lit, plan("B")] })] })).toEqual([])
    const five = Array.from({ length: 5 }, (_, at) => plan(`P${String(at)}`))
    expect(issues({ home: [pricing({ plans: five })] })).not.toEqual([])
    expect(issues({ home: [pricing({ variant: "slider" })] })).toEqual(INVALID)
    expect(issues({ home: [pricing({ glass: "frosted" })] })).toEqual(INVALID)
    expect(issues({ category: [pricing()] })).toEqual(INVALID)
  })

  it("reads a stored variant off its list as cards, keeping the plans", () => {
    expect(storedSection(pricing({ variant: "slider" }))).toMatchObject({
      variant: "cards",
      plans: [{ name: "Mağaza" }, { name: "Büyüme" }],
    })
  })
})

describe("the comparison table (compare_table)", () => {
  it("takes a table with its defaults", () => {
    const doc = layoutDocument.parse({ home: [table()] })
    expect(doc.home[0]).toMatchObject({
      ...ALWAYS,
      columns: [
        { name: "Mağaza", highlighted: false },
        { name: "Büyüme", highlighted: false },
      ],
      groups: [
        {
          title: "Satış",
          rows: [{ label: "Kupon", hint: null, cells: [yes, { kind: "soon", text: null }] }],
        },
      ],
      ...COMPARE_DEFAULTS,
    })
  })

  it("refuses a row short of a cell, a text cell without words, a word on a tick", () => {
    const short = { label: "Kupon", cells: [yes] }
    expect(issues({ home: [table({ groups: [{ rows: [short] }] })] })).not.toEqual([])
    const bare = { label: "Kullanıcı", cells: [yes, { kind: "text", text: null }] }
    expect(issues({ home: [table({ groups: [{ rows: [bare] }] })] })).toEqual(INVALID)
    const worded = { label: "Kullanıcı", cells: [{ kind: "yes", text: "evet" }, yes] }
    expect(issues({ home: [table({ groups: [{ rows: [worded] }] })] })).toEqual(INVALID)
    const said = { label: "Kullanıcı", cells: [{ kind: "text", text: "3" }, yes] }
    expect(issues({ home: [table({ groups: [{ rows: [said] }] })] })).toEqual([])
  })

  it("refuses two highlighted columns and more than sixty rows in all", () => {
    const lit = { name: "A", highlighted: true }
    expect(issues({ home: [table({ columns: [lit, lit] })] })).toEqual(INVALID)
    const row = { label: "Satır", cells: [yes, yes] }
    const full = { rows: Array.from({ length: 20 }, () => row) }
    expect(issues({ home: [table({ groups: [full, full, full] })] })).toEqual([])
    expect(issues({ home: [table({ groups: [full, full, full, { rows: [row] }] })] })).toEqual(
      INVALID
    )
  })
})

describe("the logo wall (logo_grid) and the quotes", () => {
  it("takes a wall with its defaults and refuses a picture from outside the library", () => {
    const doc = layoutDocument.parse({ home: [logos()] })
    expect(doc.home[0]).toMatchObject({
      variant: "grid",
      items: [{ image: { url: `${URL}-1.png`, alt: null }, name: "Marka 1", link: null }, {}],
      ...LOGO_GRID_DEFAULTS,
    })
    const outside = { image: { url: "javascript:alert(1)" }, name: "X" }
    expect(issues({ home: [logos({ items: [outside, mark(2)] })] })).not.toEqual([])
    expect(issues({ home: [logos({ items: [mark(1)] })] })).not.toEqual([])
    expect(issues({ home: [logos({ columns: "7" })] })).toEqual(INVALID)
  })

  it("takes quotes as a grid with its columns and lead, a carousel with its scroller", () => {
    const grid = layoutDocument.parse({ home: [quotes()] }).home[0]
    expect(grid).toMatchObject({
      variant: "grid",
      items: [{ ...quote, role: null, company: null, photo: null, logo: null }],
      ...QUOTES_DEFAULTS,
    })
    const carousel = layoutDocument.parse({ home: [quotes({ variant: "carousel" })] }).home[0]
    expect(carousel).toMatchObject({ variant: "carousel", frame: "card" })
    expect(carousel).toHaveProperty("scroller")
    expect(carousel).not.toHaveProperty("lead")
    expect(issues({ home: [quotes({ variant: "carousel", lead: "on" })] })).not.toEqual([])
    expect(issues({ home: [quotes({ items: [] })] })).not.toEqual([])
  })

  it("takes a posts section naming one blog category, and one without", () => {
    const posts = { id: "vaka01", type: "posts", post_category_id: "cterm_01KREF" }
    expect(layoutDocument.parse({ home: [posts] }).home[0]).toMatchObject({
      post_category_id: "cterm_01KREF",
    })
    expect(issues({ home: [{ ...posts, post_category_id: "../x" }] })).not.toEqual([])
    expect(
      layoutDocument.parse({ home: [{ id: "yazi01", type: "posts" }] }).home[0]
    ).not.toHaveProperty("post_category_id")
  })
})
