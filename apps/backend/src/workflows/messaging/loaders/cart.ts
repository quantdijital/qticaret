import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { PaymentFailedVars } from "../../../lib/messaging/templates"
import type { MedusaAmount } from "../../../lib/money"
import { brandOf } from "../brand"
import type { MessageLocale } from "../../../lib/errors/messages"
import { messageLocaleOf } from "../../../lib/messaging/locale"
import { greetingIn, localeField, money, personName } from "./types"
import type { Loaded } from "./types"

/** The storefront's cart page (F18 builds it). */
export const CART_PATH = "/sepet"

interface CartRow {
  email: string | null
  customer_id: string | null
  completed_at: string | Date | null
  currency_code?: string | null
  total: MedusaAmount
  shipping_address: { first_name?: string | null } | null
  metadata?: Record<string, unknown> | null
}

/** The storefront's cart page per language (`packages/ui` routes `cart`). */
const CART_PAGES: Readonly<Record<MessageLocale, string>> = { tr: CART_PATH, en: "/en/cart" }

/**
 * A cart whose payment was refused, while it is still unpaid; null once
 * the shopper paid it after all (the message would only confuse) or when
 * it has no e-mail yet.
 */
export async function loadPaymentFailed(
  container: Pick<MedusaContainer, "resolve">,
  cartId: string
): Promise<Loaded<PaymentFailedVars> | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "email",
      "customer_id",
      "completed_at",
      "currency_code",
      "total",
      "shipping_address.first_name",
      // The language checkout recorded (docs/24 E2)
      "metadata",
    ],
    filters: { id: cartId },
  })
  const cart = data[0] as CartRow | undefined
  if (!cart?.email || cart.completed_at) {
    return null
  }
  const { storefrontUrl } = await brandOf(container)
  const locale = messageLocaleOf(cart.metadata)
  return {
    vars: {
      customerName: personName(cart.shipping_address?.first_name) ?? greetingIn(locale),
      total: money(cart.total, cart.currency_code),
      cartUrl: storefrontUrl ? `${storefrontUrl}${CART_PAGES[locale]}` : null,
    },
    recipients: { email: cart.email },
    receiverId: cart.customer_id,
    resourceType: "cart",
    ...localeField(locale),
  }
}
