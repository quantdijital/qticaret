import { internationalGateIssue } from "../../../workflows/international/gate"
import { featureDefinition, INTERNATIONAL_SALES_READY } from "../features"
import { SECTIONS, isSectionName } from "../sections"
import { mergePatch } from "../sections/define"

const { full, patch, defaults } = SECTIONS.international

const saved = (body: Record<string, unknown>) => full.safeParse(mergePatch(defaults, body))

const messages = (body: Record<string, unknown>): string[] => {
  const result = saved(body)
  return result.success ? [] : result.error.issues.map((issue) => issue.message)
}

/** docs/24 §3 D1, §6: "Yurt dışı satış" and its settings. */
describe("international section", () => {
  it("starts off, in USD, every country but Turkey, PayTR, selling rate, no margin, x.99", () => {
    expect(isSectionName("international")).toBe(true)
    expect(defaults).toEqual({
      international_sales: false,
      currency: "usd",
      countries: null,
      card_provider: "paytr",
      rate_type: "forex_selling",
      margin_percent: 0,
      rounding: "ninety_nine",
      // docs/24 D2-5: the ETGB limit warning off, the cart as before
      etgb_limit_warning: false,
    })
    expect(full.safeParse(defaults).success).toBe(true)
  })

  it("never takes Turkey into the country list, in any case", () => {
    expect(messages({ countries: ["de", "tr"] })).toContain("international.turkey_not_allowed")
    expect(messages({ countries: ["TR"] })).toContain("international.turkey_not_allowed")
    expect(saved({ countries: ["DE", "us"] }).data?.countries).toEqual(["de", "us"])
  })

  it("refuses a bad code, a repeated one and an empty list", () => {
    expect(messages({ countries: ["deu"] })).toContain("international.country_invalid")
    expect(messages({ countries: ["de", "de"] })).toContain("international.country_repeated")
    expect(messages({ countries: [] })).toContain("international.countries_empty")
  })

  it("takes USD or EUR only, and a margin of 0–100 with two decimals", () => {
    expect(saved({ currency: "eur" }).success).toBe(true)
    expect(saved({ currency: "try" }).success).toBe(false)
    expect(saved({ currency: "gbp" }).success).toBe(false)
    expect(saved({ margin_percent: 2.5 }).success).toBe(true)
    expect(saved({ margin_percent: 2.55 }).success).toBe(true)
    expect(messages({ margin_percent: 2.555 })).toContain("international.margin_invalid")
    expect(saved({ margin_percent: -1 }).success).toBe(false)
    expect(saved({ margin_percent: 101 }).success).toBe(false)
  })

  it("takes the rounding and rate kinds the plan names, and no unknown field", () => {
    for (const rounding of ["ninety_nine", "whole", "none"]) {
      expect(saved({ rounding }).success).toBe(true)
    }
    expect(saved({ rounding: "ten" }).success).toBe(false)
    expect(saved({ etgb_limit_warning: true }).success).toBe(true)
    expect(saved({ etgb_limit_warning: "yes" }).success).toBe(false)
    expect(saved({ rate_type: "forex_buying" }).success).toBe(true)
    expect(saved({ rate_type: "banknote_selling" }).success).toBe(false)
    expect(patch.safeParse({ legal_ready: true }).success).toBe(false)
  })
})

describe("the international sales gate", () => {
  it("is a platform flag, off by default", () => {
    expect(featureDefinition(INTERNATIONAL_SALES_READY)).toMatchObject({
      owner: "platform",
      default: false,
    })
  })

  it("refuses turning sales on until the platform has acknowledged the preconditions", () => {
    const on = { international_sales: true }
    expect(internationalGateIssue("international", on, false, true)).toBe(
      "international.legal_not_ready"
    )
    // The flag's reason comes first, whatever the English texts
    expect(internationalGateIssue("international", on, false, false)).toBe(
      "international.legal_not_ready"
    )
    expect(internationalGateIssue("international", on, true, true)).toBeNull()
  })

  it("refuses turning sales on until the English order contracts are approved", () => {
    const on = { international_sales: true }
    expect(internationalGateIssue("international", on, true, false)).toBe(
      "international.english_legal_missing"
    )
  })

  it("gates only turning sales on: with sales on, the section saves (PR #550, L1)", () => {
    const on = { international_sales: true, margin_percent: 2 }
    expect(internationalGateIssue("international", on, false, false, true)).toBeNull()
    expect(internationalGateIssue("international", on, true, false, true)).toBeNull()
    expect(internationalGateIssue("international", on, true, false, false)).toBe(
      "international.english_legal_missing"
    )
  })

  it("lets every other save through", () => {
    expect(internationalGateIssue("international", { currency: "eur" }, false, false)).toBeNull()
    expect(
      internationalGateIssue("international", { international_sales: false }, false, false)
    ).toBeNull()
    expect(
      internationalGateIssue("payments", { international_sales: true }, false, false)
    ).toBeNull()
  })
})
