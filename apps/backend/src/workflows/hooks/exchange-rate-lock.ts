import {
  addToCartWorkflow,
  createCartWorkflow,
  refreshCartItemsWorkflow,
  updateCartWorkflow,
  updateLineItemInCartWorkflow,
} from "@medusajs/medusa/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { lockCartRate, lockedPricingContext } from "../international/cart-lock"

/**
 * A foreign-currency cart keeps the rate it started with (docs/24 §3
 * D1-2): locked to the newest price run when it first takes the
 * international currency (made in it, or moved into its region), and its
 * lines priced at that run's kept prices through checkout. The lock lives
 * in our own table, not the cart's metadata the shopper may write.
 */

interface HookCart {
  id: string
  currency_code?: string | null
}

createCartWorkflow.hooks.cartCreated(async ({ cart }: { cart: HookCart }, { container }) => {
  await lockCartRate(container, cart.id)
})

updateCartWorkflow.hooks.cartUpdated(async ({ cart }: { cart: HookCart }, { container }) => {
  await lockCartRate(container, cart.id)
})

addToCartWorkflow.hooks.setPricingContext(
  async ({ cart }: { cart: HookCart }, { container }) =>
    new StepResponse(await lockedPricingContext(container, cart.id, cart.currency_code ?? null))
)

updateLineItemInCartWorkflow.hooks.setPricingContext(
  async ({ cart }: { cart: HookCart }, { container }) =>
    new StepResponse(await lockedPricingContext(container, cart.id, cart.currency_code ?? null))
)

refreshCartItemsWorkflow.hooks.setPricingContext(
  async ({ cart_id }: { cart_id: string }, { container }) =>
    new StepResponse(await lockedPricingContext(container, cart_id))
)
