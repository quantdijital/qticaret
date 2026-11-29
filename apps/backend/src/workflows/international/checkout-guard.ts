import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { lineAddonsOf } from "../../lib/catalog/addons"
import { ValidationError } from "../../lib/errors"
import { regionPaymentProviderIds } from "../../lib/payments/card-providers"
import { cachedLegalTranslationGaps } from "../legal/translations"
import { MINIMUM_ATTRIBUTE } from "../promotions/offer-plan"
import { internationalSalesOpen } from "./gate"
import { assertCartResidency } from "./residency"
import { assertCartTurkeyInLira } from "./turkey-in-lira"

/** A promotion that discounted the cart, as its application method says. */
export interface AppliedPromotion {
  type?: string | null
  currency_code?: string | null
  /** It has the panel's basket minimum (an `item_total` rule), entered in lira (docs/24 D1-3). */
  lira_minimum?: boolean
}

export interface CheckoutFacts {
  currency: string
  /** The way to pay being started, or the cart's live session's; null: none (credit). */
  provider_id: string | null
  /** The providers the cart's region takes; null: no limit (any region but the international one). */
  region_providers: ReadonlySet<string> | null
  has_credit: boolean
  /** Lines carrying add-ons (lira amounts, `addonCurrencyProblem`). */
  has_addons: boolean
  promotions: readonly AppliedPromotion[]
  /** Read only for a foreign-currency cart (`internationalSalesOpen`). */
  sales_open: boolean
  /**
   * Read only for a foreign-currency cart: the English order contracts
   * approved for the Turkish versions in force (`englishLegalReady`).
   */
  english_legal: boolean
}

export interface CheckoutIssue {
  key: string
  field?: string
}

/**
 * Why a cart may not be paid for (security review of PR #540), null when
 * it may: a provider its region does not take (H2); for a foreign-currency
 * cart, sales closed or its rate too old (H1, M2), gift card or store
 * credit lines (lira balances, never taken 1:1 in another currency, H2),
 * add-on lines (lira amounts, PR #542 M1), a fixed-amount promotion in
 * another currency (M3), or one with the panel's basket minimum, entered
 * in lira (docs/24 D1-3).
 */
export function internationalCheckoutIssue(facts: CheckoutFacts): CheckoutIssue | null {
  if (
    facts.provider_id &&
    facts.region_providers &&
    !facts.region_providers.has(facts.provider_id)
  ) {
    return { key: "payments.provider_not_in_region", field: "provider_id" }
  }
  if (facts.currency === "try") {
    return null
  }
  if (!facts.sales_open) {
    return { key: "international.sales_closed" }
  }
  // A Turkish text published since sales opened leaves no English one in force (PR #550, M1)
  if (!facts.english_legal) {
    return { key: "international.english_orders_paused" }
  }
  if (facts.has_credit) {
    return { key: "international.credit_not_allowed" }
  }
  if (facts.has_addons) {
    return { key: "international.addons_lira_only", field: "items" }
  }
  const foreignFixed = facts.promotions.some(
    (promotion) =>
      promotion.type === "fixed" && promotion.currency_code?.toLowerCase() !== facts.currency
  )
  if (foreignFixed) {
    return { key: "international.promotion_currency", field: "promo_codes" }
  }
  // Medusa compares the lira minimum with this cart's total 1:1 (500 TL as 500 dollars)
  return facts.promotions.some((promotion) => promotion.lira_minimum)
    ? { key: "international.promotion_minimum", field: "promo_codes" }
    : null
}

interface Adjusted {
  adjustments?: ({ promotion_id?: string | null } | null)[] | null
  metadata?: Record<string, unknown> | null
}

interface CartRow {
  id: string
  currency_code?: string | null
  region_id?: string | null
  credit_lines?: ({ id: string } | null)[] | null
  items?: (Adjusted | null)[] | null
  shipping_methods?: (Adjusted | null)[] | null
  payment_collection?: {
    payment_sessions?: ({ provider_id?: string | null; status?: string | null } | null)[] | null
  } | null
}

const promotionIdsOf = (cart: CartRow): string[] => [
  ...new Set(
    [...(cart.items ?? []), ...(cart.shipping_methods ?? [])].flatMap((line) =>
      (line?.adjustments ?? []).flatMap((adjustment) =>
        adjustment?.promotion_id ? [adjustment.promotion_id] : []
      )
    )
  ),
]

async function appliedPromotions(
  container: MedusaContainer,
  ids: string[]
): Promise<AppliedPromotion[]> {
  if (ids.length === 0) {
    return []
  }
  const promotions = await container
    .resolve(Modules.PROMOTION)
    .listPromotions({ id: ids }, { relations: ["application_method", "rules"], take: null })
  return promotions.map((promotion) => ({
    type: promotion.application_method?.type ?? null,
    currency_code: promotion.application_method?.currency_code ?? null,
    lira_minimum: (promotion.rules ?? []).some((rule) => rule.attribute === MINIMUM_ATTRIBUTE),
  }))
}

const liveProvider = (cart: CartRow): string | null =>
  (cart.payment_collection?.payment_sessions ?? []).find(
    (session) => session && session.status !== "canceled" && session.status !== "error"
  )?.provider_id ?? null

/**
 * The international rules of a cart's payment, read fresh: at a payment's
 * start (`provider` the way being started) and at completion (`provider`
 * null: the cart's live session's is checked). A Turkish address is paid
 * in lira here too, however the address came (a saved address id, L1).
 */
export async function assertInternationalCheckout(
  container: MedusaContainer,
  cartId: string,
  provider: string | null,
  options: { credit?: boolean; now?: Date } = {}
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "id",
      "currency_code",
      "region_id",
      "credit_lines.id",
      "items.adjustments.promotion_id",
      "items.metadata",
      "shipping_methods.adjustments.promotion_id",
      "payment_collection.payment_sessions.provider_id",
      "payment_collection.payment_sessions.status",
    ],
    filters: { id: cartId },
  })
  const cart = data[0] as CartRow | undefined
  if (!cart) {
    return
  }
  await assertCartTurkeyInLira(container, cartId)
  const currency = (cart.currency_code ?? "try").toLowerCase()
  const foreign = currency !== "try"
  const issue = internationalCheckoutIssue({
    currency,
    provider_id: options.credit ? null : (provider ?? liveProvider(cart)),
    region_providers: cart.region_id
      ? await regionPaymentProviderIds(container, cart.region_id)
      : null,
    has_credit: (cart.credit_lines ?? []).some(Boolean),
    has_addons: (cart.items ?? []).some((line) => lineAddonsOf(line?.metadata) !== null),
    promotions: foreign ? await appliedPromotions(container, promotionIdsOf(cart)) : [],
    sales_open: foreign ? await internationalSalesOpen(container, currency, options.now) : true,
    english_legal: foreign
      ? (await cachedLegalTranslationGaps(container, "en")).length === 0
      : true,
  })
  if (issue) {
    throw new ValidationError(issue.key, issue.field ? { field: issue.field } : undefined)
  }
  // docs/24 D1-6: a service bought by a resident Turkish citizen is paid in lira
  if (foreign) {
    await assertCartResidency(container, cartId)
  }
}

/** The same rules as a step of the payment's start (`start-cart-payment.ts`, `start-credit-checkout.ts`). */
export const assertInternationalCheckoutStep = createStep(
  "international-assert-checkout",
  async (input: { cart_id: string; provider_id: string | null }, { container }) => {
    await assertInternationalCheckout(container, input.cart_id, input.provider_id, {
      credit: input.provider_id === null,
    })
    return new StepResponse(true)
  }
)
