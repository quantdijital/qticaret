import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ConflictError, ValidationError } from "../../lib/errors"
import { higherStep, isFulfillmentMode, nextPushStep } from "../../lib/marketplaces/fulfillment"
import type { PushStep } from "../../lib/marketplaces/fulfillment"
import { pushAbilityOf } from "../../lib/marketplaces/registry"
import { CLOSED_STAGES } from "../../lib/marketplaces/stages"
import { marketplaceChannelSchema } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { PackageStage } from "../../lib/marketplaces/adapter"
import { listingSettings, marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"
import { skipsMarketplaceOrder } from "./orders-channel"

type Container = Pick<MedusaContainer, "resolve">

/**
 * T-P7a's queue (docs/entegrasyonlar/pazaryeri.md §5): what the shop did
 * to a marketplace order (started it, packed it, handed it over, typed its
 * invoice number) becomes the step wanted on its packages; the job
 * (`fulfillment-run.ts`) sends them, in order, one call at a time. Nothing
 * here calls the marketplace: a subscriber or a route stays quick and a
 * marketplace that is down loses nothing.
 */

export const PACKAGE_FIELDS = [
  "id",
  "channel",
  "marketplace_order_id",
  "remote_package_id",
  "remote_status",
  "stage",
  "last_pushed_status",
  "fulfillment_mode",
  "fulfillment_id",
  "cargo_tracking_number",
  "carrier_name",
  "superseded_by",
  "push_target",
  "invoice_number",
  "own_tracking_number",
  "push_attempts",
  "push_retry_after",
  "push_error",
  "label_stored_at",
  "ship_by_at",
  "invoice_id",
  "invoice_file_id",
  "invoice_doc",
  "invoice_issued_at",
  "invoice_link_sent_at",
  "cancel_request",
  "cancel_error",
] as const

export interface PackageRow {
  id: string
  channel: string
  marketplace_order_id: string
  remote_package_id: string
  remote_status: string
  stage: string
  last_pushed_status: string | null
  fulfillment_mode: string | null
  fulfillment_id: string | null
  cargo_tracking_number: string | null
  carrier_name: string | null
  superseded_by: string | null
  push_target: string | null
  invoice_number: string | null
  own_tracking_number: string | null
  push_attempts: number
  push_retry_after: Date | string | null
  push_error: string | null
  label_stored_at: Date | string | null
  ship_by_at: Date | string | null
  invoice_id: string | null
  invoice_file_id: string | null
  invoice_doc: string | null
  invoice_issued_at: Date | string | null
  invoice_link_sent_at: Date | string | null
  cancel_request: Record<string, unknown> | null
  cancel_error: string | null
}

/** The order's marketplace row and its live packages (not split away, not closed); null when not a marketplace order. */
export async function orderPackages(
  container: Container,
  orderId: string
): Promise<{ channel: MarketplaceChannelName; packages: PackageRow[] } | null> {
  const marketplace = marketplaceOf(container)
  const [order] = await marketplace.listMarketplaceOrders(
    { order_id: orderId },
    { select: ["id", "channel"], take: 1 }
  )
  const channel = marketplaceChannelSchema.safeParse(order?.channel)
  if (!order || !channel.success) {
    return null
  }
  const rows = (await marketplace.listMarketplacePackages(
    { marketplace_order_id: order.id },
    { select: [...PACKAGE_FIELDS], order: { created_at: "ASC" } }
  )) as unknown as PackageRow[]
  return {
    channel: channel.data,
    packages: rows.filter(
      (row) => !row.superseded_by && !CLOSED_STAGES.has(row.stage as PackageStage)
    ),
  }
}

/** Long enough for a run's few marketplace calls; past it 409 `marketplaces.fulfillment_busy`. */
const QUEUE_WAIT_SECONDS = 30

export interface QueueExtra {
  invoice_number?: string
  own_tracking_number?: string
  fulfillment_id?: string
}

/**
 * Wants `step` on the order's live packages (a later step keeps the one
 * already wanted if it is further). The package takes the channel's
 * fulfillment mode the first time it is queued and keeps it. Answers the
 * packages queued; 0 for an order that is not the marketplace's.
 */
export async function queuePackagePush(
  container: Container,
  orderId: string,
  step: PushStep,
  extra: QueueExtra = {}
): Promise<number> {
  const first = await orderPackages(container, orderId)
  if (!first || first.packages.length === 0) {
    return 0
  }
  // Under the channel's fulfillment key, read again: Medusa's packed and
  // handed-over events come together, and the run clears what it told; a
  // write from a stale read would lose the other's step (CI, T-P7a)
  return underChannelLock(
    container,
    first.channel,
    "fulfillment",
    () => queueLocked(container, orderId, step, extra),
    QUEUE_WAIT_SECONDS
  )
}

/** Of these parcels, the ones cancelled in Medusa. */
async function cancelledParcels(container: Container, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set()
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "fulfillment",
    fields: ["id", "canceled_at"],
    filters: { id: ids },
  })
  return new Set(
    (data as { id: string; canceled_at?: unknown }[])
      .filter((parcel) => Boolean(parcel.canceled_at))
      .map((parcel) => parcel.id)
  )
}

async function queueLocked(
  container: Container,
  orderId: string,
  step: PushStep,
  extra: QueueExtra
): Promise<number> {
  const found = await orderPackages(container, orderId)
  if (!found || found.packages.length === 0) {
    return 0
  }
  // Our e-invoice gives the number (T-P7b): one typed too would be a second invoice. Decided
  // under the key the job takes ours under, so the two cannot cross (PR #648 review O1)
  if (
    extra.invoice_number &&
    (found.packages.some((row) => row.invoice_id !== null) ||
      !(await skipsMarketplaceOrder(container, "einvoice-queue", orderId)))
  ) {
    throw new ConflictError("marketplaces.invoice_is_ours")
  }
  const mode = (await listingSettings(container, found.channel)).fulfillment_mode
  const marketplace = marketplaceOf(container)
  const cancelled = extra.fulfillment_id
    ? await cancelledParcels(
        container,
        found.packages.flatMap((row) => (row.fulfillment_id ? [row.fulfillment_id] : []))
      )
    : new Set<string>()
  for (const row of found.packages) {
    // A new parcel takes the place of a cancelled one: its label goes on the new parcel (review D3)
    const rebind =
      extra.fulfillment_id !== undefined &&
      extra.fulfillment_id !== row.fulfillment_id &&
      (!row.fulfillment_id || cancelled.has(row.fulfillment_id))
    await marketplace.updateMarketplacePackages({
      id: row.id,
      push_target: higherStep(row.push_target, step),
      fulfillment_mode: isFulfillmentMode(row.fulfillment_mode) ? row.fulfillment_mode : mode,
      // Due now: a step the shop just asked for is not held back by an old failure's wait
      push_retry_after: null,
      ...(extra.invoice_number
        ? { invoice_number: extra.invoice_number, invoice_issued_at: new Date() }
        : {}),
      ...(extra.own_tracking_number ? { own_tracking_number: extra.own_tracking_number } : {}),
      ...(rebind ? { fulfillment_id: extra.fulfillment_id ?? null, label_stored_at: null } : {}),
    })
  }
  return found.packages.length
}

/**
 * The order screen's "Hazırlamaya başla" and the invoice number form:
 * refused (404) for an order that is not the marketplace's and (400
 * `marketplaces.package_not_open`) when no package can take the step now
 * (shipped, cancelled, already invoiced).
 */
export async function queueFromPanel(
  container: Container,
  orderId: string,
  step: "picking" | "invoiced",
  invoiceNumber?: string
): Promise<number> {
  const found = await orderPackages(container, orderId)
  if (!found) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.order_not_found")
  }
  const open = found.packages.filter((row) => {
    const next = nextPushStep(
      {
        ...row,
        push_target: step,
        invoice_number: invoiceNumber ?? row.invoice_number,
      },
      pushAbilityOf(found.channel)
    )
    return next !== null || row.push_target !== null
  })
  if (open.length === 0) {
    throw new ValidationError("marketplaces.package_not_open")
  }
  return queuePackagePush(
    container,
    orderId,
    step,
    invoiceNumber ? { invoice_number: invoiceNumber } : {}
  )
}
