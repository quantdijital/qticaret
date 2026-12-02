import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { InvoiceDocument } from "../../lib/marketplaces/adapter"
import { invoiceDocDue, invoiceLinkUrl } from "../../lib/marketplaces/invoice"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { EINVOICE_MODULE } from "../../modules/einvoice"
import type EinvoiceModuleService from "../../modules/einvoice/service"
import { openAdapter } from "./adapters"
import { packageRefOf, packageRow } from "./fulfillment-push"
import type { PackageRow } from "./fulfillment-queue"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A package's invoice document sent to its marketplace (T-P7b; pazaryeri.md
 * §5): after its number (Invoiced), the link to our invoice's PDF or the
 * PDF itself (ours, or the one the shop gave for an invoice made
 * elsewhere). The marketplace call first, the row marked after it (as
 * T-P7a's steps, review D2): a crash between the two sends it again, which
 * the marketplace takes as already held (Trendyol 409). Nothing to undo: an
 * invoice the marketplace holds is not taken back by us.
 */

export interface SendInvoiceInput {
  package_id: string
  channel: MarketplaceChannelName
}

/** Our invoice's PDF key, when it is issued and has one. */
async function ourPdf(container: Container, invoiceId: string): Promise<string | null> {
  const [invoice] = await container
    .resolve<EinvoiceModuleService>(EINVOICE_MODULE)
    .listInvoices({ id: invoiceId }, { select: ["status", "pdf_file_id"], take: 1 })
  return invoice?.status === "issued" ? (invoice.pdf_file_id ?? null) : null
}

/** The document as the row says it goes; thrown when it cannot be made now. */
export async function documentOf(container: Container, row: PackageRow): Promise<InvoiceDocument> {
  if (!row.invoice_number) {
    throw new Error("marketplaces: an invoice document needs its number")
  }
  const issuedAt = row.invoice_issued_at ? new Date(row.invoice_issued_at) : new Date()
  if (row.invoice_doc === "link") {
    const url = row.invoice_id ? invoiceLinkUrl(row.invoice_id) : null
    if (!url) {
      throw new Error("marketplaces: the invoice link has no public address")
    }
    return { number: row.invoice_number, issuedAt, url }
  }
  const fileId =
    row.invoice_file_id ?? (row.invoice_id ? await ourPdf(container, row.invoice_id) : null)
  if (!fileId) {
    throw new Error("marketplaces: the invoice PDF is missing")
  }
  const pdf = await container.resolve(Modules.FILE).getAsBuffer(fileId)
  return { number: row.invoice_number, issuedAt, pdf: new Uint8Array(pdf) }
}

export const sendInvoiceDocumentStep = createStep(
  "marketplace-send-invoice-document",
  async (input: SendInvoiceInput, { container }) => {
    const row = await packageRow(container, input.package_id)
    if (!row || !invoiceDocDue(row)) {
      return new StepResponse({ sent: false })
    }
    const adapter = await openAdapter(container, input.channel)
    if (!adapter.sendInvoice) {
      throw new Error(`marketplaces: ${input.channel} takes no invoice document`)
    }
    const document = await documentOf(container, row)
    await adapter.sendInvoice(
      { market: DEFAULT_MARKET },
      await packageRefOf(container, row),
      document
    )
    return new StepResponse({ sent: true })
  }
)

export const markInvoiceSentStep = createStep(
  "marketplace-mark-invoice-sent",
  async (input: SendInvoiceInput & { sent: boolean }, { container }) => {
    if (input.sent) {
      await marketplaceOf(container).updateMarketplacePackages({
        id: input.package_id,
        invoice_link_sent_at: new Date(),
        push_attempts: 0,
        push_error: null,
        push_retry_after: null,
      })
    }
    return new StepResponse({ sent: input.sent })
  }
)

export const sendMarketplaceInvoiceWorkflow = createWorkflow(
  "marketplace-send-invoice",
  (input: SendInvoiceInput) => {
    const sent = sendInvoiceDocumentStep(input)
    const marked = markInvoiceSentStep(
      transform({ input, sent }, ({ input, sent }) => ({ ...input, sent: sent.sent }))
    )
    return new WorkflowResponse(marked)
  }
)
