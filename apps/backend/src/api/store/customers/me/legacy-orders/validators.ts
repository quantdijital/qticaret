import { z } from "@medusajs/framework/zod"

export const LEGACY_ORDER_PAGE_MAX = 50

/**
 * A page of old orders (adr/0042 §4): `limit` and `offset` only, nothing
 * else (no customer, no e-mail, no `fields`). The panel's list takes the same.
 */
export const GetLegacyOrders = z
  .object({
    limit: z.coerce.number().int().min(1).max(LEGACY_ORDER_PAGE_MAX).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type GetLegacyOrdersType = z.infer<typeof GetLegacyOrders>

/** One order: no query at all. */
export const GetLegacyOrder = z.object({}).strict()
