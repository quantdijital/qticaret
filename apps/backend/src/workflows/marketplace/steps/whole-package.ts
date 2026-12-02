import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ConflictError } from "../../../lib/errors"
import { isMarketplaceOrder } from "../orders-channel"
import { hasShippingOption } from "../orders-shipping"

/**
 * No part shipments on a marketplace order (pazaryeri.md §5 "Kısmi
 * gönderim yok", T-P7a): the marketplace's package goes whole, or a line
 * is "not supplied" there (T-P8). "Kargoya ver" with a part of the lines
 * is refused, 409 `marketplaces.ship_whole_package`; the panel does not
 * offer it on such an order.
 *
 * A marketplace order without a shipping option (one imported before
 * T-P7a, or whose system option could not be made) is refused too, 409
 * `marketplaces.ship_no_method`: Medusa would otherwise pack it with an
 * option it found by no id. Never a silent parcel.
 */
export const assertWholePackageStep = createStep(
  "marketplace-assert-whole-package",
  async (input: { order_id: string; partial: boolean }, { container }) => {
    if (!(await isMarketplaceOrder(container, input.order_id))) {
      return new StepResponse(null)
    }
    if (input.partial) {
      throw new ConflictError("marketplaces.ship_whole_package")
    }
    if (!(await hasShippingOption(container, input.order_id))) {
      throw new ConflictError("marketplaces.ship_no_method")
    }
    return new StepResponse(null)
  }
)
