import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { ValidationError } from "../../../../../../lib/errors"
import { readRawBody } from "../../../../../http/raw-body"
import {
  attachMarketplaceInvoiceFileWorkflow,
  invoiceFileTargets,
  storeInvoiceFile,
} from "../../../../../../workflows/marketplace/invoice-file"

const MAX_PDF_BYTES = 5 * 1024 * 1024

/**
 * `POST /admin/orders/:id/marketplace-packages/invoice-file` (T-P7b): the
 * PDF of an invoice made elsewhere, sent as it is (`application/pdf`),
 * after its number. Kept in the private store; the job sends it to the
 * marketplace as a file. 202. Refused before a byte is kept when the order
 * is not the marketplace's (404), is invoiced by us (409), its channel
 * takes no file (400) or has no number yet (400).
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  if (!req.headers["content-type"]?.startsWith("application/pdf")) {
    throw new ValidationError("einvoice.pdf_invalid")
  }
  const orderId = req.params["id"] ?? ""
  await invoiceFileTargets(req.scope, orderId)
  const bytes = await readRawBody(req, MAX_PDF_BYTES)
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new ValidationError("einvoice.pdf_invalid")
  }
  const fileId = await storeInvoiceFile(req.scope, bytes)
  try {
    const { result } = await attachMarketplaceInvoiceFileWorkflow(req.scope).run({
      input: { order_id: orderId, file_id: fileId },
    })
    res.status(202).json({ queued: result })
  } catch (error) {
    await req.scope
      .resolve(Modules.FILE)
      .deleteFiles([fileId])
      .catch(() => undefined)
    throw error
  }
}
