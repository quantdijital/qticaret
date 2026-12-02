import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { pdfFilename } from "../../../lib/invoicing/filename"
import { invoiceOfLinkToken } from "../../../lib/marketplaces/invoice"
import { marketplaceInvoicePdf } from "../../../workflows/marketplace/invoice-file"

/**
 * GET /marketplace-invoices/:token (T-P7b): the PDF of our invoice of a
 * marketplace order, the link the marketplace keeps and shows its buyer.
 * No session and no end (the marketplace asks for a lasting link); the
 * token, an HMAC of the invoice's id, is the only key, and opens only an
 * issued invoice sent to a marketplace. Anything else is 404, alike.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const invoiceId = invoiceOfLinkToken(req.params["token"] ?? "")
  const found = invoiceId ? await marketplaceInvoicePdf(req.scope, invoiceId) : null
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "einvoice.pdf_missing")
  }
  const pdf = await req.scope.resolve(Modules.FILE).getAsBuffer(found.pdf_file_id)
  // Only a PDF goes out as one: a stored file that is not would be read as what it looks like
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "einvoice.pdf_missing")
  }
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Disposition", `inline; filename="${pdfFilename(found.number, found.id)}"`)
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("X-Robots-Tag", "noindex, nofollow")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.send(pdf)
}
