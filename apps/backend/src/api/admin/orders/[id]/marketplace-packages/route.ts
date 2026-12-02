import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { isPushParked, nextPushStep } from "../../../../../lib/marketplaces/fulfillment"
import { orderPackages } from "../../../../../workflows/marketplace/fulfillment-queue"
import { listingSettings } from "../../../../../workflows/marketplace/listings-context"
import { invoiceIsOurs } from "../../../../../workflows/marketplace/invoice-file"
import { invoiceDocsOf } from "../../../../../lib/marketplaces/invoice"
import { CHANNEL_CAPABILITIES, pushAbilityOf } from "../../../../../lib/marketplaces/registry"
import { marketplaceOf } from "../../../../../workflows/marketplace/listings-context"
import { CANCELLABLE_STAGES } from "../../../../../workflows/marketplace/seller-cancel"

const iso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null)

/**
 * `GET /admin/orders/:id/marketplace-packages` (T-P7a): the order's
 * marketplace packages for its screen, `marketplace: null` for any other
 * order. Numbers and statuses only: the buyer is on the order itself.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const found = await orderPackages(req.scope, req.params["id"] ?? "")
  if (!found) {
    res.json({ marketplace: null })
    return
  }
  const settings = await listingSettings(req.scope, found.channel)
  const capabilities = CHANNEL_CAPABILITIES[found.channel]
  const lines = found.packages.length
    ? ((await marketplaceOf(req.scope).listMarketplaceOrderLines(
        { marketplace_package_id: found.packages.map((row) => row.id) },
        {
          select: [
            "id",
            "marketplace_package_id",
            "line_item_id",
            "quantity",
            "cancelled_quantity",
          ],
        }
      )) as unknown as {
        id: string
        marketplace_package_id: string
        line_item_id: string | null
        quantity: number
        cancelled_quantity: number
      }[])
    : []
  res.json({
    marketplace: {
      channel: found.channel,
      fulfillment_mode: settings.fulfillment_mode,
      // T-P7b: who invoices this order (abroad: elsewhere, whatever the setting) and what the channel takes
      invoice_by: (await invoiceIsOurs(req.scope, req.params["id"] ?? "")) ? "ours" : "external",
      invoice_docs: capabilities ? invoiceDocsOf(capabilities) : [],
      packages: found.packages.map((row) => ({
        id: row.id,
        remote_package_id: row.remote_package_id,
        remote_status: row.remote_status,
        stage: row.stage,
        last_pushed_status: row.last_pushed_status,
        // What is still to be told; null when nothing waits
        waiting: nextPushStep(row, pushAbilityOf(found.channel)),
        push_error: row.push_error,
        // Stopped until the shop retries (a refusal, or too many failures; review D1)
        parked: isPushParked(row.push_retry_after),
        fulfillment_mode: row.fulfillment_mode ?? settings.fulfillment_mode,
        carrier_name: row.carrier_name,
        cargo_tracking_number: row.cargo_tracking_number,
        own_tracking_number: row.own_tracking_number,
        invoice_number: row.invoice_number,
        // The document: waiting to go (`link`/`file`), sent when, a PDF the shop gave
        invoice_doc: row.invoice_doc,
        invoice_sent_at: iso(row.invoice_link_sent_at),
        invoice_file: row.invoice_file_id !== null,
        label_ready: row.label_stored_at !== null,
        ship_by_at: iso(row.ship_by_at),
        // T-P8: "Tedarik edilemedi": the lines, a cancel waiting, the last one's error
        cancellable: CANCELLABLE_STAGES.has(row.stage) && row.last_pushed_status !== "invoiced",
        cancel_pending: row.cancel_request !== null,
        cancel_error: row.cancel_error,
        lines: lines
          .filter((line) => line.marketplace_package_id === row.id)
          .map((line) => ({
            id: line.id,
            line_item_id: line.line_item_id,
            quantity: line.quantity,
            cancelled_quantity: line.cancelled_quantity,
          })),
      })),
    },
  })
}
