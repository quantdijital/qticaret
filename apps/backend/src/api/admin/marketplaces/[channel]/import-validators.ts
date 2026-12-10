import { z } from "@medusajs/framework/zod"
import {
  IMPORT_ACTIONS,
  IMPORT_DECISIONS,
  IMPORT_ITEM_STATUSES,
  IMPORT_WARNINGS,
  PRICE_RULES,
} from "../../../../lib/marketplaces/import/types"
import { STOCK_USES } from "../../../../lib/marketplaces/import/stock-check"

/** The product import's requests (adr/0092 Ek 2026-12-03; the panel contract). */

const id = z.string().trim().min(1).max(100)

export const AdminPostImportScan = z
  .object({ include_archived: z.boolean().default(false) })
  .strict()
export type AdminPostImportScanType = z.infer<typeof AdminPostImportScan>

export const AdminGetImportItems = z
  .object({
    decision: z.enum(IMPORT_DECISIONS).optional(),
    status: z.enum(IMPORT_ITEM_STATUSES).optional(),
    action: z.enum([...IMPORT_ACTIONS, "unresolved"]).optional(),
    warning: z.enum(IMPORT_WARNINGS).optional(),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .strict()
export type AdminGetImportItemsType = z.infer<typeof AdminGetImportItems>

export const AdminPostImportDecision = z
  .object({
    ids: z.array(id).min(1).max(500),
    action: z.enum(IMPORT_ACTIONS),
    target_product_id: id.optional(),
  })
  .strict()
export type AdminPostImportDecisionType = z.infer<typeof AdminPostImportDecision>

export const AdminPostImportStart = z
  .object({
    publish: z.boolean().default(false),
    import_stock: z.boolean().default(true),
    price_rule: z.enum(PRICE_RULES).default("same"),
    percent: z.number().min(-90).max(200).nullable().default(null),
    keep_marketplace_prices: z.boolean().default(true),
  })
  .strict()
export type AdminPostImportStartType = z.infer<typeof AdminPostImportStart>

export const AdminPostImportCancel = z.object({}).strict()
export type AdminPostImportCancelType = z.infer<typeof AdminPostImportCancel>

/** The shop's choice on items whose listings wait for stock (`stock_mismatch`). */
export const AdminPostImportStock = z
  .object({ item_ids: z.array(id).min(1).max(200), use: z.enum(STOCK_USES) })
  .strict()
export type AdminPostImportStockType = z.infer<typeof AdminPostImportStock>

export const AdminPostImportRetry = z
  .object({ ids: z.array(id).min(1).max(500).optional() })
  .strict()
export type AdminPostImportRetryType = z.infer<typeof AdminPostImportRetry>
