import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MessageLocale } from "../../../lib/errors/messages"
import {
  DAY_MS,
  LOOKBACK_MS,
  bestDrop,
  priceDropOf,
} from "../../../lib/marketing-automations/rules"
import type { PriceStep } from "../../../lib/marketing-automations/rules"
import { MESSAGE_LOCALES, messageLocaleOf } from "../../../lib/messaging/locale"
import { fromMedusaAmount } from "../../../lib/money"
import { DISCOUNT_RULE } from "../../../lib/pricing/discount"
import type { AutomationSettings } from "../../../modules/platform-settings/sections"
import { PRICE_HISTORY_MODULE } from "../../../modules/price-history"
import type PriceHistoryModuleService from "../../../modules/price-history/service"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import { shopCurrency } from "../../pricing/variant-sale/read"
import type { Candidate } from "./candidates"
import { localesPricedOtherwiseNow } from "./market-currency"

type Container = Pick<MedusaContainer, "resolve">

/** Wishlist lines read at most in one run. */
const LINES_MAX = 1_000

const kurus = (value: unknown): number =>
  fromMedusaAmount(value as string | number, { allowRounding: true })

/** Each variant's price in force, when it was recorded in the lookback (its latest row). */
const LATEST = `WITH latest AS (
  SELECT DISTINCT ON (r.variant_id) r.variant_id, r.id
    FROM price_record r
   WHERE r.deleted_at IS NULL AND r.currency_code = ?
     AND r.recorded_at >= ? AND r.recorded_at <= ?
   ORDER BY r.variant_id, r.recorded_at DESC, r.seq DESC)`

export interface WishlistRow {
  id: string
  customer_id: string
  product_id: string
  variant_id: string
  created_at: Date | string
  email: string
  /** The account's language (`qt_locale`), as written. */
  locale: string | null
  /** The currency of the customer's last order, lower case; null without one. */
  last_currency: string | null
}

/**
 * The customers' languages left out, as SQL over `c`: those whose market
 * prices in another currency. Null when every language is (nothing to read).
 */
export function localeClause(
  out: readonly MessageLocale[]
): { sql: string; bindings: string[] } | null {
  const kept = MESSAGE_LOCALES.filter((locale) => !out.includes(locale))
  if (kept.length === 0) {
    return null
  }
  if (out.length === 0) {
    return { sql: "", bindings: [] }
  }
  // An account without a language we write in is written to in Turkish (messageLocaleOf)
  return out.includes(CATALOG_LOCALE)
    ? {
        sql: `AND c.metadata->>'qt_locale' IN (${kept.map(() => "?").join(", ")})`,
        bindings: [...kept],
      }
    : {
        sql: `AND COALESCE(c.metadata->>'qt_locale', '') NOT IN (${out.map(() => "?").join(", ")})`,
        bindings: [...out],
      }
}

/**
 * Whether the line's customer sees prices in the shop's currency: their
 * account's language is not one priced otherwise, and their last order
 * (if any) was paid in it. The read's SQL keeps the same lines; this is
 * its check in code.
 */
export const shopsInCurrency = (
  row: Pick<WishlistRow, "locale" | "last_currency">,
  currency: string,
  out: readonly MessageLocale[]
): boolean =>
  !out.includes(messageLocaleOf({ qt_locale: row.locale })) &&
  (row.last_currency === null || row.last_currency.toLowerCase() === currency.toLowerCase())

/**
 * Price drop (docs/27 M4): the signal is the wishlist (signed-in
 * customers only; stock alerts are for what cannot be bought). Starts
 * from the prices recorded in the lookback, in the shop's currency, so
 * old drops are never told, reads the wishlist lines of those variants
 * (or of their product, kept as a whole) whose line and price have not
 * been told yet, oldest line first, and keeps a line whose price came
 * down at least `price_drop_percent` against what the customer saw
 * (`priceDropOf`). Once per line and price row. A customer whose market
 * prices in another currency (an English account while the shop sells
 * abroad, a last order paid in another) is left out: the prices are the
 * shop's currency (docs/27 M4 review).
 */
export async function priceDropCandidates(
  container: Container,
  settings: AutomationSettings,
  now: Date
): Promise<Candidate[]> {
  const currency = await shopCurrency(container)
  const out = await localesPricedOtherwiseNow(container, currency)
  const locales = localeClause(out)
  if (!locales) {
    return []
  }
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  const window = [currency, new Date(now.getTime() - LOOKBACK_MS.price_drop), now]
  const { rows: lines } = await knex.raw<{ rows: WishlistRow[] }>(
    `${LATEST}
     SELECT w.id, w.customer_id, w.product_id, w.variant_id, w.created_at, c.email,
            c.metadata->>'qt_locale' AS locale, last.currency AS last_currency
       FROM wishlist_item w
       JOIN customer c ON c.id = w.customer_id AND c.deleted_at IS NULL AND c.email IS NOT NULL
       LEFT JOIN LATERAL (
              SELECT lower(o.currency_code) AS currency FROM "order" o
               WHERE o.customer_id = w.customer_id AND o.deleted_at IS NULL
                 AND o.is_draft_order = false
               ORDER BY o.created_at DESC LIMIT 1) last ON true
      WHERE w.deleted_at IS NULL
        ${locales.sql}
        AND (last.currency IS NULL OR last.currency = lower(?))
        AND EXISTS (
              SELECT 1 FROM latest l
                JOIN product_variant v ON v.id = l.variant_id AND v.deleted_at IS NULL
               WHERE v.product_id = w.product_id
                 AND (w.variant_id = '' OR w.variant_id = l.variant_id)
                 AND NOT EXISTS (
                       SELECT 1 FROM automation_send s
                        WHERE s.deleted_at IS NULL AND s.automation = 'price_drop'
                          AND s.subject_key = w.id AND s.period_key = l.id))
      ORDER BY w.created_at ASC, w.id ASC
      LIMIT ?`,
    [...window, ...locales.bindings, currency, LINES_MAX]
  )
  const kept = lines.filter((line) => shopsInCurrency(line, currency, out))
  if (kept.length === 0) {
    return []
  }
  const { rows: changed } = await knex.raw<{ rows: { variant_id: string; product_id: string }[] }>(
    `${LATEST}
     SELECT l.variant_id, v.product_id
       FROM latest l
       JOIN product_variant v ON v.id = l.variant_id AND v.deleted_at IS NULL
      WHERE v.product_id IN (${[...new Set(kept.map((line) => line.product_id))].map(() => "?").join(", ")})`,
    [...window, ...new Set(kept.map((line) => line.product_id))]
  )
  const productOf = new Map(changed.map((row) => [row.variant_id, row.product_id] as const))
  const changedByProduct = new Map<string, string[]>()
  for (const [variant, product] of productOf) {
    changedByProduct.set(product, [...(changedByProduct.get(product) ?? []), variant])
  }
  const oldest = Math.min(...kept.map((line) => new Date(line.created_at).getTime()))
  const since = new Date(
    Math.min(oldest, now.getTime() - LOOKBACK_MS.price_drop - DISCOUNT_RULE.windowDays * DAY_MS)
  )
  const history = await container
    .resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
    .historyOf([...productOf.keys()], currency, since)
  const stepsOf = (variant: string): PriceStep[] =>
    (history.get(variant) ?? []).map((row) => ({
      id: row.id,
      at: new Date(row.recorded_at),
      amount: kurus(row.amount),
    }))
  return kept.flatMap((line): Candidate[] => {
    const variants = line.variant_id
      ? productOf.has(line.variant_id)
        ? [line.variant_id]
        : []
      : (changedByProduct.get(line.product_id) ?? [])
    const addedAt = new Date(line.created_at)
    const drops = variants.map((variant) => {
      const drop = priceDropOf(stepsOf(variant), addedAt, settings.price_drop_percent)
      return drop ? { ...drop, variant } : null
    })
    const drop = bestDrop(drops)
    const variant = drops.find((each) => each?.step_id === drop?.step_id)?.variant
    if (!drop || !variant) {
      return []
    }
    return [
      {
        automation: "price_drop",
        subject_key: line.id,
        period_key: drop.step_id,
        source_id: line.id,
        customer_id: line.customer_id,
        email: line.email,
        facts: { variant_id: variant, before: drop.before, now: drop.now, currency },
      },
    ]
  })
}
