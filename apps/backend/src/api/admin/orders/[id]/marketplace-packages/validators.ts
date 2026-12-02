import { z } from "@medusajs/framework/zod"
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
