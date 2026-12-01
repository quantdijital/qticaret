import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ConflictError } from "../../../lib/errors"
import { isMarketplaceOrder } from "../orders-channel"

/**
 * No part shipments on a marketplace order (pazaryeri.md §5 "Kısmi
 * gönderim yok", T-P7a): the marketplace's package goes whole, or a line
 * is "not supplied" there (T-P8). "Kargoya ver" with a part of the lines
 * is refused, 409 `marketplaces.ship_whole_package`; the panel does not
 * offer it on such an order.
 */
export const assertWholePackageStep = createStep(
  "marketplace-assert-whole-package",
  async (input: { order_id: string; partial: boolean }, { container }) => {
    if (input.partial && (await isMarketplaceOrder(container, input.order_id))) {
      throw new ConflictError("marketplaces.ship_whole_package")
    }
    return new StepResponse(null)
  }
)
