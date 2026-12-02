import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { queueFromPanel } from "../../../../../../workflows/marketplace/fulfillment-queue"
import type { AdminPostMarketplaceInvoiceType } from "../validators"

/**
 * `POST /admin/orders/:id/marketplace-packages/invoice` (T-P7a): the
 * invoice's number, for the packages' Invoiced (after their Picking, which
 * goes first if it has not). The invoice made outside is the shop's; our
 * own e-invoice's number and the invoice link are T-P7b. 202, queued for
 * the worker.
 */
export async function POST(
  req: MedusaRequest<AdminPostMarketplaceInvoiceType>,
  res: MedusaResponse
): Promise<void> {
  const queued = await queueFromPanel(
    req.scope,
    req.params["id"] ?? "",
    "invoiced",
    req.validatedBody.invoice_number
  )
  res.status(202).json({ queued })
}
