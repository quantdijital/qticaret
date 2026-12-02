import { randomUUID } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { ConflictError, ValidationError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { invoiceDocsOf } from "../../lib/marketplaces/invoice"
import { CHANNEL_CAPABILITIES } from "../../lib/marketplaces/registry"
import { EINVOICE_MODULE } from "../../modules/einvoice"
import type EinvoiceModuleService from "../../modules/einvoice/service"
import { orderPackages } from "./fulfillment-queue"
import { marketplaceOf } from "./listings-context"
import { skipsMarketplaceOrder } from "./orders-channel"

type Container = Pick<MedusaContainer, "resolve">

/**
 * T-P7b's invoice files. The public link's lookup (only an issued invoice
 * a marketplace package carries), and the PDF the shop gives for an
 * invoice made elsewhere (`invoice_by: external`, or an order abroad): kept
 * in the private store and sent to the marketplace as a file after the
 * number. A file given again replaces the one not yet sent.
 */

/** The invoice a public link names, when a marketplace package carries it and it is issued with its PDF. */
export async function marketplaceInvoicePdf(
  container: Container,
  invoiceId: string
): Promise<{ id: string; number: string | null; pdf_file_id: string } | null> {
  const [carried] = await marketplaceOf(container).listMarketplacePackages(
    // A link closed by a KVKK erasure answers nothing (PR #648 review D1)
    { invoice_id: invoiceId, invoice_link_revoked_at: null },
    { select: ["id"], take: 1 }
  )
  if (!carried) {
    return null
  }
  const [invoice] = await container
    .resolve<EinvoiceModuleService>(EINVOICE_MODULE)
    .listInvoices({ id: invoiceId }, { select: ["id", "status", "number", "pdf_file_id"], take: 1 })
  if (invoice?.status !== "issued" || !invoice.pdf_file_id) {
    return null
  }
  return { id: invoice.id, number: invoice.number ?? null, pdf_file_id: invoice.pdf_file_id }
}

/** Whether the order's invoice is ours (its channel's setting, not abroad): numbers come from it, not the shop. */
export const invoiceIsOurs = async (container: Container, orderId: string): Promise<boolean> =>
  !(await skipsMarketplaceOrder(container, "einvoice-queue", orderId))

export interface AttachInvoiceFileInput {
  order_id: string
  /** The PDF already in the private store (`storeInvoiceFile`). */
  file_id: string
}

interface Target {
  id: string
  previous: string | null
  doc: string | null
}

/**
 * The packages a shop's PDF goes on, checked before a byte is kept and
 * again in the workflow: a marketplace order (404), not invoiced by us
 * (409), a channel that takes a file (400), a number given first (400),
 * a document not sent yet (409).
 */
export async function invoiceFileTargets(container: Container, orderId: string): Promise<Target[]> {
  const found = await orderPackages(container, orderId)
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.order_not_found")
  }
  if (await invoiceIsOurs(container, orderId)) {
    throw new ConflictError("marketplaces.invoice_is_ours")
  }
  const capabilities = CHANNEL_CAPABILITIES[found.channel]
  if (!capabilities || !invoiceDocsOf(capabilities).includes("file")) {
    throw new ValidationError("marketplaces.invoice_file_unsupported")
  }
  const open = found.packages.filter((row) => !row.invoice_link_sent_at)
  if (open.length === 0) {
    throw new ConflictError("marketplaces.invoice_already_sent")
  }
  if (open.some((row) => !row.invoice_number)) {
    throw new ValidationError("marketplaces.invoice_number_first")
  }
  return open.map((row) => ({ id: row.id, previous: row.invoice_file_id, doc: row.invoice_doc }))
}

/** The PDF into the private store (it names the buyer); its key. */
export async function storeInvoiceFile(container: Container, bytes: Uint8Array): Promise<string> {
  const upload = await container.resolve(Modules.FILE).getUploadStream({
    // Not guessable: a local store guards files by their name only
    filename: `pazaryeri-fatura-${randomUUID()}.pdf`,
    mimeType: "application/pdf",
    access: "private",
  })
  upload.writeStream.end(Buffer.from(bytes))
  await upload.promise
  return upload.fileKey
}

const checkInvoiceFileStep = createStep(
  "marketplace-check-invoice-file",
  async (input: { order_id: string }, { container }) =>
    new StepResponse(await invoiceFileTargets(container, input.order_id))
)

const attachInvoiceFileStep = createStep(
  "marketplace-attach-invoice-file",
  async (input: { targets: Target[]; file_id: string }, { container }) => {
    const marketplace = marketplaceOf(container)
    for (const target of input.targets) {
      await marketplace.updateMarketplacePackages({
        id: target.id,
        invoice_file_id: input.file_id,
        invoice_doc: "file",
        push_retry_after: null,
      })
    }
    return new StepResponse(input.targets, input.targets)
  },
  async (targets, { container }) => {
    for (const target of targets ?? []) {
      await marketplaceOf(container).updateMarketplacePackages({
        id: target.id,
        invoice_file_id: target.previous,
        invoice_doc: target.doc,
      })
    }
  }
)

/** The file it replaced, gone last; a leftover is only logged. */
const removeReplacedFilesStep = createStep(
  "marketplace-remove-replaced-invoice-files",
  async (input: { targets: Target[]; file_id: string }, { container }) => {
    const old = [
      ...new Set(input.targets.flatMap((each) => (each.previous ? [each.previous] : []))),
    ].filter((id) => id !== input.file_id)
    if (old.length > 0) {
      await container
        .resolve(Modules.FILE)
        .deleteFiles(old)
        .catch((error: unknown) => {
          logger.warn({
            event: "marketplaces.invoice_file_cleanup_failed",
            err: errorSummary(error),
          })
        })
    }
    return new StepResponse(old.length)
  }
)

export const attachMarketplaceInvoiceFileWorkflow = createWorkflow(
  "marketplace-attach-invoice-file",
  (input: AttachInvoiceFileInput) => {
    const targets = checkInvoiceFileStep(
      transform({ input }, ({ input }) => ({ order_id: input.order_id }))
    )
    const attach = transform({ targets, input }, ({ targets, input }) => ({
      targets,
      file_id: input.file_id,
    }))
    attachInvoiceFileStep(attach)
    removeReplacedFilesStep(attach)
    return new WorkflowResponse(transform({ targets }, ({ targets }) => targets.length))
  }
)
