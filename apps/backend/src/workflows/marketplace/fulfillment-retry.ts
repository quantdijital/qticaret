import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { isPushParked, nextPushStep } from "../../lib/marketplaces/fulfillment"
import { pushAbilityOf } from "../../lib/marketplaces/registry"
import { orderPackages } from "./fulfillment-queue"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The order screen's "Yeniden dene" (review D1): a package whose push
 * stopped (a refusal, or too many failures) is due again with its count
 * from zero; the job sends it within two minutes. 404 for an order that is
 * not the marketplace's, 400 `marketplaces.package_not_open` when nothing
 * waits to be told.
 */
export async function retryPackagePushes(container: Container, orderId: string): Promise<number> {
  const first = await orderPackages(container, orderId)
  if (!first) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.order_not_found")
  }
  return underChannelLock(
    container,
    first.channel,
    "fulfillment",
    async () => {
      const found = await orderPackages(container, orderId)
      // A step still to tell, or a stopped label (its parcel's agreed-carrier label)
      const waiting = (found?.packages ?? []).filter(
        (row) =>
          nextPushStep(row, pushAbilityOf(first.channel)) !== null ||
          isPushParked(row.push_retry_after)
      )
      if (waiting.length === 0) {
        throw new ValidationError("marketplaces.package_not_open")
      }
      for (const row of waiting) {
        await marketplaceOf(container).updateMarketplacePackages({
          id: row.id,
          push_attempts: 0,
          push_retry_after: null,
        })
      }
      return waiting.length
    },
    30
  )
}
