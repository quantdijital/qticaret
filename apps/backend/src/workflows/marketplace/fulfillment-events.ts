import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { isConflictError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { TRACKING_NUMBER_PATTERN } from "../../lib/marketplaces/fulfillment"
import { openAdapter } from "./adapters"
import { assertRunnable } from "./core"
import { pushChannelPackages } from "./fulfillment-run"
import { orderPackages, queuePackagePush } from "./fulfillment-queue"
import { planStanding } from "./orders-run"

/**
 * Medusa's parcel events on a marketplace order (T-P7a; pazaryeri.md §5):
 *
 * - `order.fulfillment_created` (packed: the label's step) wants Picking
 *   and binds the parcel to the packages (its label goes there);
 * - `shipment.created` (handed over) wants the own carrier's tracking
 *   number, taken from the shipment's label, when the package goes by the
 *   shop's carrier; by the marketplace's carrier there is nothing to send.
 *
 * Each queues the step and tries the order's packages at once (the worker
 * runs the events); what does not pass waits for the two-minute job. An
 * order that is not the marketplace's is left alone. Never throws: the
 * shop's shipping does not wait on the marketplace.
 */

type Container = MedusaContainer

async function tryNow(container: Container, orderId: string): Promise<void> {
  const found = await orderPackages(container, orderId)
  if (!found || found.packages.length === 0) {
    return
  }
  const { channel } = found
  if ((await planStanding(container, channel)) === "off") {
    return
  }
  try {
    await assertRunnable(container, channel, "fulfillment")
    const adapter = await openAdapter(container, channel)
    await pushChannelPackages(
      container,
      channel,
      adapter,
      found.packages.map((row) => row.id)
    )
  } catch (error) {
    if (!isConflictError(error)) {
      throw error
    }
    // Paused for its account, bound elsewhere or a run holds the key: the job's turn
  }
}

async function trackingOf(container: Container, fulfillmentId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "fulfillment",
    fields: ["id", "order.id", "labels.tracking_number"],
    filters: { id: fulfillmentId },
  })
  const row = data[0] as
    | {
        order?: { id?: string } | null
        labels?: ({ tracking_number?: string | null } | null)[] | null
      }
    | undefined
  const number = row?.labels
    ?.map((label) => label?.tracking_number?.trim() ?? "")
    .find((value) => value !== "")
  return { orderId: row?.order?.id ?? null, tracking: number ?? null }
}

export async function onFulfillmentCreated(
  container: Container,
  data: { order_id?: string; fulfillment_id?: string }
): Promise<void> {
  if (!data.order_id) {
    return
  }
  try {
    const queued = await queuePackagePush(
      container,
      data.order_id,
      "picking",
      data.fulfillment_id ? { fulfillment_id: data.fulfillment_id } : {}
    )
    if (queued > 0) {
      await tryNow(container, data.order_id)
    }
  } catch (error) {
    logger.warn({ event: "marketplaces.package_queue_failed", err: errorSummary(error) })
  }
}

export async function onShipmentCreated(
  container: Container,
  data: { id?: string }
): Promise<void> {
  if (!data.id) {
    return
  }
  try {
    const { orderId, tracking } = await trackingOf(container, data.id)
    if (!orderId) {
      return
    }
    // A number that is no tracking number (a space, a link) is not sent; the package still goes on
    const own = tracking && TRACKING_NUMBER_PATTERN.test(tracking) ? tracking : null
    const queued = await queuePackagePush(
      container,
      orderId,
      own ? "tracking" : "picking",
      own ? { own_tracking_number: own, fulfillment_id: data.id } : { fulfillment_id: data.id }
    )
    if (queued > 0) {
      await tryNow(container, orderId)
    }
  } catch (error) {
    logger.warn({ event: "marketplaces.package_queue_failed", err: errorSummary(error) })
  }
}
