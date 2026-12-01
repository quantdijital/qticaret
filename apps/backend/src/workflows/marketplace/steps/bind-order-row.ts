import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import type MarketplaceModuleService from "../../../modules/marketplace/service"

/**
 * The Medusa order written on its marketplace row inside the workflow that
 * placed it (review C1): an order placed is an order bound, so a run that
 * fails afterwards finds it on the row and binds it again instead of placing
 * a second one. Undone (the order is undone too) by clearing it.
 */
export const bindOrderRowStep = createStep(
  "marketplace-bind-order-row",
  async (input: { row_id: string; order_id: string }, { container }) => {
    await container
      .resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
      .updateMarketplaceOrders({ id: input.row_id, order_id: input.order_id })
    return new StepResponse(undefined, input.row_id)
  },
  async (rowId, { container }) => {
    if (!rowId) {
      return
    }
    await container
      .resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
      .updateMarketplaceOrders({ id: rowId, order_id: null })
  }
)
