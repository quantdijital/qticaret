import type { MedusaContainer } from "@medusajs/framework/types"
import type { Kurus } from "../../../../lib/money"
import type { BulkProduct } from "../../../catalog/bulk-edit/products"
import { assignInverse } from "../kinds/assign-change"
import { docOf, draftProblems } from "../kinds/content-note"
import { fieldTextProblems } from "../kinds/fields"
import { PriceRule, priceLines, rounded, undoPriceWrite } from "../kinds/prices-plan"
import type { PriceProduct } from "../kinds/prices-plan"
import { createCodeAction, payloadOf, promotionBody, promotionProblem } from "../kinds/promotion"
import { stockBack } from "../kinds/stock-undo"

/** adr/0093 Ek 2026-12-04: what each kind works out on the server, before and after a click. */

// A link is defined against the running app's modules; its query name is all that is read here
jest.mock("../../../../links/product-brand", () => ({
  __esModule: true,
  default: { entryPoint: "product_brand" },
}))

const k = (value: number) => value as Kurus

const product = (amount: number | null, cost: number | null = null): PriceProduct => ({
  id: "prod_1",
  title: "Şef bıçağı",
  variants: [
    {
      id: "variant_1",
      title: "20 cm",
      prices:
        amount === null ? [] : [{ id: "price_1", currency_code: "try", amount, rules_count: 0 }],
      variant_extension: { cost },
    },
  ],
})

describe("price rules", () => {
  it("rounds to whole lira or down to ,90 / ,99", () => {
    expect(rounded(k(11050), "whole")).toBe(11100)
    expect(rounded(k(11000), "90")).toBe(10990)
    expect(rounded(k(11095), "90")).toBe(11090)
    expect(rounded(k(11000), "99")).toBe(10999)
    expect(rounded(k(11037), "none")).toBe(11037)
  })

  it("refuses a rise over 300%, a fall over 90%, nothing at all and a price of zero", () => {
    expect(PriceRule.safeParse({ mode: "percent", value: 10 }).success).toBe(true)
    expect(PriceRule.safeParse({ mode: "percent", value: 301 }).success).toBe(false)
    expect(PriceRule.safeParse({ mode: "percent", value: -95 }).success).toBe(false)
    expect(PriceRule.safeParse({ mode: "percent", value: 0 }).success).toBe(false)
    expect(PriceRule.safeParse({ mode: "set", value: 0 }).success).toBe(false)
    expect(PriceRule.safeParse({ mode: "amount", value: 2_000_000 }).success).toBe(false)
  })

  it("works out each variant's new price, its change and whether it falls below cost", () => {
    const [line] = priceLines(product(100, 12_000), { mode: "percent", value: 10 }, "90")

    expect(line).toMatchObject({
      before: 100,
      after: 109.9,
      change: 9.9,
      state: "change",
      below_cost: true,
    })
  })

  it("skips a variant without a base TRY price and says why", () => {
    const [line] = priceLines(product(null), { mode: "percent", value: 10 }, "none")

    expect(line).toMatchObject({ state: "skipped", note: "bulk_edit.no_price", after: null })
  })

  it("calls a price already so unchanged", () => {
    const [line] = priceLines(product(100), { mode: "set", value: 100 }, "none")

    expect(line?.state).toBe("unchanged")
  })

  it("puts back only the prices still at what the action set", () => {
    const written = [{ variant_id: "variant_1", before: 100, after: 110 }]

    expect(undoPriceWrite(product(110), written)).toMatchObject({ moved: 0 })
    expect(undoPriceWrite(product(110), written).variants).toHaveLength(1)
    expect(undoPriceWrite(product(125), written)).toEqual({ variants: [], moved: 1 })
  })
})

describe("stock undo", () => {
  const stocked = (quantity: number): BulkProduct => ({
    id: "prod_1",
    handle: "sef",
    title: "Şef",
    status: "published",
    variants: [
      {
        id: "variant_1",
        inventory_items: [
          {
            inventory_item_id: "iitem_1",
            inventory: { location_levels: [{ location_id: "sloc_1", stocked_quantity: quantity }] },
          },
        ],
      },
    ],
  })
  const written = { id: "prod_1", diff: { "stock:iitem_1": { before: 5, after: 8 } } }

  it("moves a level back by what the action added", () => {
    expect(stockBack(stocked(8), written, "sloc_1")).toEqual({
      adjust: [{ inventory_item_id: "iitem_1", location_id: "sloc_1", adjustment: -3 }],
      moved: 0,
    })
  })

  it("leaves a level that moved since (a sale) as it is", () => {
    expect(stockBack(stocked(7), written, "sloc_1")).toEqual({ adjust: [], moved: 1 })
  })
})

describe("assignment undo", () => {
  it("takes an added tag off and puts a removed one back", () => {
    const tag = { action: "tag" as const, mode: "add" as const, tag_id: "ptag_1" }
    expect(assignInverse(tag, [{ id: "prod_1", diff: {} }])).toEqual([
      { change: { ...tag, mode: "remove" }, ids: ["prod_1"] },
    ])
  })

  it("puts a removed category back as primary where it was the primary one", () => {
    const change = { action: "category" as const, mode: "remove" as const, category_id: "pcat_1" }
    const inverse = assignInverse(change, [
      { id: "prod_1", diff: { primary_category_id: { before: "pcat_1", after: null } } },
      { id: "prod_2", diff: {} },
    ])

    expect(inverse).toEqual([
      { change: { ...change, mode: "add" }, ids: ["prod_2"] },
      { change: { ...change, mode: "primary" }, ids: ["prod_1"] },
    ])
  })
})

describe("text kinds", () => {
  it("refuses a draft with a link and lets plain words through", () => {
    const plain = { kind: "post" as const, title: "Bıçak bakımı", paragraphs: ["Kuru tutun."] }
    expect(draftProblems(plain)).toBeNull()
    expect(
      draftProblems({ ...plain, paragraphs: ["Detaylar için https://ornek.com adresine bakın."] })
    ).not.toBeNull()
  })

  it("makes one plain paragraph per text", () => {
    expect(docOf(["Bir", "İki"]).content).toHaveLength(2)
  })

  it("checks a product text for its field", () => {
    expect(
      fieldTextProblems("seo_title", "Şef Bıçağı 20 cm, Paslanmaz Çelik Mutfak Bıçağı")
    ).toEqual([])
    expect(
      fieldTextProblems("seo_title", "Şef Bıçağı 20 cm, Paslanmaz Çelik www.ornek.com")
    ).not.toEqual([])
  })
})

describe("draft discount code", () => {
  const now = new Date("2026-12-04T09:00:00Z")
  const base = { code: "yaz10", type: "percentage" as const, value: 10 }

  it("keeps the code in the shop's form and refuses what the panel's form refuses", () => {
    expect(payloadOf({ ...base, code: "İndirim-10" }).code).toBe("INDIRIM-10")
    expect(promotionProblem(base, now)).toBeNull()
    expect(promotionProblem({ ...base, code: "a b" }, now)).toBe("invalid_code")
    expect(promotionProblem({ ...base, value: 150 }, now)).toBe("invalid_percentage")
    expect(promotionProblem({ ...base, type: "fixed", value: 2_000_000 }, now)).toBe(
      "invalid_amount"
    )
    expect(promotionProblem({ ...base, starts_on: "2026-12-10", ends_on: "2026-12-05" }, now)).toBe(
      "ends_before_start"
    )
    expect(promotionProblem({ ...base, ends_on: "2026-12-01" }, now)).toBe("ends_in_past")
  })

  it("builds the panel's body, always a draft", () => {
    const body = promotionBody(
      payloadOf({
        ...base,
        type: "fixed",
        value: 50,
        minimum_basket: 500,
        ends_on: "2026-12-31",
        usage_limit: 100,
      }),
      "abc"
    )

    expect(body).toMatchObject({
      code: "YAZ10",
      status: "draft",
      is_automatic: false,
      is_tax_inclusive: true,
      limit: 100,
      application_method: { type: "fixed", target_type: "order", value: 50, currency_code: "try" },
      rules: [{ attribute: "item_total", operator: "gte", values: ["500"] }],
      campaign: { campaign_identifier: "YAZ10-ABC", starts_at: null },
    })
    expect(promotionBody(payloadOf(base), "abc")).not.toHaveProperty("campaign")
  })

  const containerWith = (taken: boolean) =>
    ({
      resolve: () => ({
        listPromotions: () => Promise.resolve(taken ? [{ id: "promo_1" }] : []),
      }),
    }) as unknown as MedusaContainer
  const context = (taken: boolean) => ({
    container: containerWith(taken),
    role: "owner" as const,
    locale: "tr" as const,
    user_id: "user_1",
    action_id: null,
  })

  it("prepares a card for a free code and refuses a taken one", async () => {
    const free = await createCodeAction.propose(context(false), base)
    const taken = await createCodeAction.propose(context(true), base)

    expect(free.ok).toBe(true)
    expect(free.ok && free.proposal.preview.warnings.map((each) => each.code)).toEqual([
      "draft_only",
    ])
    expect(taken).toMatchObject({ ok: false, error: "code_taken" })
  })

  it("writes nothing when the code was taken after the card", async () => {
    const ran = await createCodeAction.execute(context(true), payloadOf(base))

    expect(ran).toEqual({ stale: true })
  })
})
