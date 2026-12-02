import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ConflictError } from "../../../lib/errors"
import { isMarketplaceOrder } from "../orders-channel"
import { hasShippingOption, marketplaceShippingOptionId } from "../orders-shipping"

/**
 * No part shipments on a marketplace order (pazaryeri.md §5 "Kısmi
 * gönderim yok", T-P7a): the marketplace's package goes whole, or a line
 * is "not supplied" there (T-P8). "Kargoya ver" with a part of the lines
 * is refused, 409 `marketplaces.ship_whole_package`; the panel does not
 * offer it on such an order.
 *
 * A marketplace order without a shipping option (one imported before
 * T-P7a, or whose system option could not be made then) ships on the
 * shop's system option ("Pazaryeri kargosu", made on first need): its id
 * goes to Medusa's fulfillment, which would otherwise look an option up
 * by no id. The order itself is not changed. When the system option
 * cannot be made either (no warehouse or profile), 409
 * `marketplaces.ship_no_method`. Never a silent parcel.
 */
export async function wholePackagePlan(
  container: Parameters<typeof isMarketplaceOrder>[0] &
    Parameters<typeof marketplaceShippingOptionId>[0],
  input: { order_id: string; partial: boolean }
): Promise<{ shipping_option_id: string | null }> {
  if (!(await isMarketplaceOrder(container, input.order_id))) {
    return { shipping_option_id: null }
  }
  if (input.partial) {
    throw new ConflictError("marketplaces.ship_whole_package")
  }
  if (await hasShippingOption(container, input.order_id)) {
    return { shipping_option_id: null }
  }
  // T-P7a follow-up: an older order goes on the system option
  const optionId = await marketplaceShippingOptionId(container).catch(() => null)
  if (!optionId) {
    throw new ConflictError("marketplaces.ship_no_method")
  }
  return { shipping_option_id: optionId }
}

export const assertWholePackageStep = createStep(
  "marketplace-assert-whole-package",
  async (input: { order_id: string; partial: boolean }, { container }) =>
    new StepResponse(await wholePackagePlan(container, input))
)
