import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { DEFAULT_MESSAGE_LOCALE, ORDER_LOCALE_KEY } from "../../lib/messaging/locale"

/**
 * What the cart's `qt_locale` becomes for the language checkout is in, or
 * undefined to leave it: a Turkish checkout writes nothing on a cart that
 * never had another language, so a Turkish order's metadata is as before.
 */
export function nextCartLocale(
  metadata: Record<string, unknown> | null | undefined,
  locale: string
): string | undefined {
  const current = metadata?.[ORDER_LOCALE_KEY]
  if (current === locale) {
    return undefined
  }
  if (locale === DEFAULT_MESSAGE_LOCALE && current === undefined) {
    return undefined
  }
  return locale
}

interface Input {
  cart_id: string
  locale: string
}

interface Undo {
  cart_id: string
  before: Record<string, unknown> | null
}

const recordCartLocaleStep = createStep(
  "checkout-record-cart-locale",
  async (input: Input, { container }) => {
    const carts = container.resolve(Modules.CART)
    const [cart] = await carts.listCarts(
      { id: input.cart_id },
      { select: ["id", "metadata", "completed_at"] }
    )
    // A completed cart is its order's: its language was settled when it was placed
    const next =
      cart && !cart.completed_at ? nextCartLocale(cart.metadata, input.locale) : undefined
    if (!cart || next === undefined) {
      return new StepResponse({ recorded: false }, null)
    }
    const before = cart.metadata ?? null
    await carts.updateCarts(input.cart_id, {
      metadata: { ...before, [ORDER_LOCALE_KEY]: next },
    })
    const undo: Undo = { cart_id: input.cart_id, before }
    return new StepResponse({ recorded: true }, undo)
  },
  async (undo: Undo | null | undefined, { container }) => {
    if (!undo) {
      return
    }
    await container.resolve(Modules.CART).updateCarts(undo.cart_id, { metadata: undo.before ?? {} })
  }
)

/**
 * Records the storefront language checkout runs in on the cart (docs/24
 * E2): Medusa copies the cart's metadata to its order, and the order's
 * messages are written in it. Under the cart's own lock, so another writer
 * of its metadata (the order note, the fraud signals) never drops a key.
 */
export const recordCartLocaleWorkflow = createWorkflow(
  "checkout-record-cart-locale",
  (input: Input) => {
    acquireLockStep({ key: input.cart_id, timeout: 5, ttl: 30 })
    const recorded = recordCartLocaleStep(input)
    releaseLockStep({ key: input.cart_id })
    return new WorkflowResponse(recorded)
  }
)
