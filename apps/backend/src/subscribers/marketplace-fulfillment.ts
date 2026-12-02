import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import {
  onFulfillmentCreated,
  onShipmentCreated,
} from "../workflows/marketplace/fulfillment-events"

/**
 * A marketplace order's parcel packed or handed over (T-P7a): its packages'
 * Picking and the own carrier's tracking number are queued and tried at
 * once (`fulfillment-events.ts`). Any other order is left alone.
 */
export default async function marketplaceFulfillment({
  event: { name, data },
  container,
}: SubscriberArgs<{ id?: string; order_id?: string; fulfillment_id?: string }>) {
  if (name === "shipment.created") {
    await onShipmentCreated(container, data)
    return
  }
  await onFulfillmentCreated(container, data)
}

export const config: SubscriberConfig = {
  event: ["order.fulfillment_created", "shipment.created"],
}
