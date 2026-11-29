import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { errorSummary, logger } from "../../lib/logging"
import { CATALOG_LOCALE, isStorefrontLocale } from "../../lib/seo/locales"
import { recordCartLocaleWorkflow } from "../../workflows/checkout/cart-locale"

/**
 * The language a checkout call runs in (docs/24 E2): the storefront's
 * `?locale=` (Medusa's `req.locale`, the query's only: `store-locale.ts`),
 * none for Turkish. A language the storefront does not serve is no
 * language: nothing is recorded for it.
 */
export function checkoutLocaleOf(req: MedusaRequest): string | null {
  const locale = (req as { locale?: unknown }).locale
  if (locale === undefined || locale === null || locale === "") {
    return CATALOG_LOCALE
  }
  return isStorefrontLocale(locale) ? locale : null
}

/**
 * Where paying starts (`/store/carts/:id/payment-session`, every way to
 * pay) and where an offline payment completes: the cart's language is
 * recorded server-side (`qt_locale`, refused from a storefront by
 * `refuseReservedMetadata`), and its order is written to in it. Failing to
 * record lets checkout through, logged: the order's messages fall back to
 * Turkish.
 */
export async function recordCheckoutLocale(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const cartId = req.params["id"]
  const locale = checkoutLocaleOf(req)
  if (req.method !== "POST" || !cartId || locale === null) {
    next()
    return
  }
  try {
    await recordCartLocaleWorkflow(req.scope).run({ input: { cart_id: cartId, locale } })
  } catch (error) {
    logger.warn({ event: "checkout.locale_not_recorded", err: errorSummary(error) })
  }
  next()
}
