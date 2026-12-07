import { z } from "@medusajs/framework/zod"
import { LEGACY_ORDER_STATUSES } from "../../../lib/migration/legacy-order"
import { LEGACY_ORDER_PAGE_MAX } from "../../store/customers/me/legacy-orders/validators"

/** The shortest search the archive takes (the panel waits for it too). */
export const LEGACY_SEARCH_MIN = 2

/**
 * The whole archive's page (adr/0042 §4, Siparişler > Önceki platform):
 * paging, a search (the order's number, a customer's name or e-mail, a
 * guest's billing name or e-mail exactly) and a fixed status. `fields=id`
 * asks for the whole archive's ids and count alone, the search and status
 * not applied (so nothing found by a name goes unrecorded): the panel's check
 * whether to draw the tab, not recorded as a read of personal data
 * (`SENSITIVE_READS` safe fields).
 */
export const AdminGetLegacyOrders = z
  .object({
    limit: z.coerce.number().int().min(1).max(LEGACY_ORDER_PAGE_MAX).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
    // Two characters at least: one would match nearly every row's detail (empty is no search)
    q: z
      .string()
      .trim()
      .max(100)
      .refine((text) => text === "" || text.length >= LEGACY_SEARCH_MIN, {
        message: "legacy_orders.search_too_short",
      })
      .optional(),
    status: z.enum(LEGACY_ORDER_STATUSES).optional(),
    // The audit-skip contract (`SENSITIVE_READS` safe fields `["id"]`): a read asking for
    // these fields alone is not recorded, so the answer must name nobody. Never widen it
    // to a field that shows a person, and never apply `q` under it.
    fields: z.literal("id").optional(),
  })
  .strict()
export type AdminGetLegacyOrdersType = z.infer<typeof AdminGetLegacyOrders>

/** One order: no query. */
export const AdminGetLegacyOrder = z.object({}).strict()
