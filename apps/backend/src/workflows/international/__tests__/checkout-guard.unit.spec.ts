import { internationalCheckoutIssue } from "../checkout-guard"
import type { CheckoutFacts } from "../checkout-guard"

const PAYTR = "pp_paytr_paytr"
const IYZICO = "pp_iyzico_iyzico"

const usd = (over: Partial<CheckoutFacts> = {}): CheckoutFacts => ({
  currency: "usd",
  provider_id: PAYTR,
  region_providers: new Set([PAYTR]),
  has_credit: false,
  promotions: [],
  sales_open: true,
  english_legal: true,
  ...over,
})

describe("international checkout rules (security review of PR #540)", () => {
  it("lets an open foreign cart with its region's provider through", () => {
    expect(internationalCheckoutIssue(usd())).toBeNull()
    // Credit checkout and a completion without a live session name no provider
    expect(internationalCheckoutIssue(usd({ provider_id: null }))).toBeNull()
  })

  it("refuses a provider the region does not take (H2)", () => {
    expect(internationalCheckoutIssue(usd({ provider_id: IYZICO }))).toEqual({
      key: "payments.provider_not_in_region",
      field: "provider_id",
    })
    expect(
      internationalCheckoutIssue(usd({ provider_id: "pp_cash-on-delivery_cash-on-delivery" }))
    ).toMatchObject({ key: "payments.provider_not_in_region" })
  })

  it("stops a foreign cart once sales are closed or its rate too old (H1, M2)", () => {
    expect(internationalCheckoutIssue(usd({ sales_open: false }))).toEqual({
      key: "international.sales_closed",
    })
  })

  it("refuses lira credit on a foreign cart (H2)", () => {
    expect(internationalCheckoutIssue(usd({ has_credit: true }))).toEqual({
      key: "international.credit_not_allowed",
    })
  })

  it("refuses a fixed-amount promotion in another currency or none (M3)", () => {
    const refused = { key: "international.promotion_currency", field: "promo_codes" }
    expect(
      internationalCheckoutIssue(usd({ promotions: [{ type: "fixed", currency_code: "try" }] }))
    ).toEqual(refused)
    expect(
      internationalCheckoutIssue(usd({ promotions: [{ type: "fixed", currency_code: null }] }))
    ).toEqual(refused)
    expect(
      internationalCheckoutIssue(
        usd({
          promotions: [
            { type: "fixed", currency_code: "USD" },
            { type: "percentage", currency_code: null },
          ],
        })
      )
    ).toBeNull()
  })

  it("leaves a lira cart to its own rules", () => {
    expect(
      internationalCheckoutIssue({
        currency: "try",
        provider_id: IYZICO,
        region_providers: null,
        has_credit: true,
        promotions: [{ type: "fixed", currency_code: null }],
        sales_open: false,
        english_legal: false,
      })
    ).toBeNull()
  })

  it("stops a foreign cart while its English contracts are not in force (PR #550, M1)", () => {
    expect(internationalCheckoutIssue(usd({ english_legal: false }))).toEqual({
      key: "international.english_legal_missing",
    })
    // Closed sales say so first
    expect(internationalCheckoutIssue(usd({ english_legal: false, sales_open: false }))).toEqual({
      key: "international.sales_closed",
    })
  })
})
