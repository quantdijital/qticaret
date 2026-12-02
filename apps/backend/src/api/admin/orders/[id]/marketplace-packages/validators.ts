import { z } from "@medusajs/framework/zod"
import { SELLER_CANCEL_REASONS } from "../../../../../lib/marketplaces/claims"
import { INVOICE_NUMBER_PATTERN } from "../../../../../lib/marketplaces/fulfillment"

/** `POST /admin/orders/:id/marketplace-packages/invoice`: the invoice's number, as the marketplace takes it. */
export const AdminPostMarketplaceInvoice = z
  .object({
    invoice_number: z
      .string()
      .trim()
      .regex(INVOICE_NUMBER_PATTERN, { message: "marketplaces.invoice_number_invalid" }),
  })
  .strict()

export type AdminPostMarketplaceInvoiceType = z.infer<typeof AdminPostMarketplaceInvoice>

/** `POST /admin/orders/:id/marketplace-packages/cancel` (T-P8): whole lines of one package, and why. */
export const AdminPostMarketplaceCancel = z
  .object({
    package_id: z.string().regex(/^mppkg_[A-Za-z0-9]{1,40}$/),
    line_ids: z
      .array(z.string().regex(/^[A-Za-z0-9_]{1,60}$/))
      .min(1)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "marketplaces.cancel_lines_invalid",
      }),
    reason: z.enum(SELLER_CANCEL_REASONS),
  })
  .strict()

export type AdminPostMarketplaceCancelType = z.infer<typeof AdminPostMarketplaceCancel>
