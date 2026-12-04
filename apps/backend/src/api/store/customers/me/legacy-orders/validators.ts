import { z } from "@medusajs/framework/zod"

export const LEGACY_ORDER_PAGE_MAX = 50

/**
 * The page's language as the storefront's reads send it on a prefixed page
 * (`?locale=en`, `inRequestLanguage`). Medusa's `applyLocale` takes it off
 * the query on `/store` before validation; it is named here so the strict
 * schemas never turn an English page's call into a 400 if that changes.
 * The answer does not depend on it.
 */
const locale = z.string().max(16).optional()

/**
 * A page of old orders (adr/0042 §4): `limit` and `offset` only, nothing
 * else (no customer, no e-mail, no `fields`). The panel's list takes the same.
 */
export const GetLegacyOrders = z
  .object({
    limit: z.coerce.number().int().min(1).max(LEGACY_ORDER_PAGE_MAX).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
    locale,
  })
  .strict()
export type GetLegacyOrdersType = z.infer<typeof GetLegacyOrders>

/** One order: no query but the language. */
export const GetLegacyOrder = z.object({ locale }).strict()
