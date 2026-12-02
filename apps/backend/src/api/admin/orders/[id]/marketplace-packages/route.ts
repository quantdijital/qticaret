import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { isPushParked, nextPushStep } from "../../../../../lib/marketplaces/fulfillment"
import { orderPackages } from "../../../../../workflows/marketplace/fulfillment-queue"
import { listingSettings } from "../../../../../workflows/marketplace/listings-context"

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
  res.json({
    marketplace: {
      channel: found.channel,
      fulfillment_mode: settings.fulfillment_mode,
      packages: found.packages.map((row) => ({
        id: row.id,
        remote_package_id: row.remote_package_id,
        remote_status: row.remote_status,
        stage: row.stage,
        last_pushed_status: row.last_pushed_status,
        // What is still to be told; null when nothing waits
        waiting: nextPushStep(row),
        push_error: row.push_error,
        // Stopped until the shop retries (a refusal, or too many failures; review D1)
        parked: isPushParked(row.push_retry_after),
        fulfillment_mode: row.fulfillment_mode ?? settings.fulfillment_mode,
        carrier_name: row.carrier_name,
        cargo_tracking_number: row.cargo_tracking_number,
        own_tracking_number: row.own_tracking_number,
        invoice_number: row.invoice_number,
        label_ready: row.label_stored_at !== null,
        ship_by_at: iso(row.ship_by_at),
      })),
    },
  })
}
