"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import type { ActionResult } from "@qticaret/ui"
import { rememberAddress } from "@/lib/account/auth"
import { sessionToken } from "@/lib/account/session"
import { regionMoveOf } from "@/lib/cart/market-region"
import { checkoutCart } from "@/lib/checkout/cart"
import { foreignAddressFromForm, foreignAddressPayload } from "@/lib/checkout/foreign-address"
import { checkoutError } from "@/lib/checkout/place-order"
import { requestLocale } from "@/lib/i18n/request"
import { regionCountries, requestMarket } from "@/lib/store-api/market"
import { storePost } from "@/lib/store-api/server"
import { asksForeignAddress } from "@/lib/views/checkout-foreign"
import { afterAddressPath } from "@/lib/views/checkout-steps"
import { pathTo, routeTo } from "@qticaret/ui/routes"

/**
 * The address step abroad (docs/24 §3 D1): a foreign delivery address on
 * the cart, in the page's market. Only where the checkout offers the form
 * (a page abroad while the shop sells there, never a payment link's cart);
 * the country one of the region's. A cart still in lira (it had a Turkish
 * address) moves to the market's region with the address in the same
 * update, so the backend's Turkey-in-lira rule sees the new country; the
 * address goes on again after it, as Medusa keeps only the country of a
 * one-country region's move.
 */
export async function saveForeignAddress(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const locale = await requestLocale()
  const cart = await checkoutCart()
  if (!cart) {
    redirect(routeTo("cart", locale))
  }
  const market = await requestMarket()
  if (!asksForeignAddress(market, cart)) {
    return { ok: false, error: "checkout.address_invalid" }
  }
  const parsed = foreignAddressFromForm(form, await regionCountries(market.regionId))
  if (!parsed.ok) {
    return { ok: false, error: parsed.error }
  }
  const payload = foreignAddressPayload(parsed.value)
  const path = `/store/carts/${encodeURIComponent(cart.id)}`
  const target = regionMoveOf(cart.region_id, market.regionId)
  try {
    if (target) {
      await storePost(path, { region_id: target, ...payload })
    }
  } catch (error) {
    return { ok: false, error: checkoutError(error, "checkout.address_invalid") }
  }
  try {
    await storePost(path, payload)
  } catch (error) {
    // The cart has moved but kept only the country: the shopper saves the address again
    return {
      ok: false,
      error: target
        ? "checkout.address_save_again"
        : checkoutError(error, "checkout.address_invalid"),
    }
  }
  // A signed-in customer's address goes into their book for next time (best effort)
  if (await sessionToken()) {
    const address = parsed.value
    await rememberAddress({
      first_name: address.first_name,
      last_name: address.last_name,
      phone: address.phone,
      address_1: address.address_1,
      address_2: address.address_2 || null,
      city: address.city,
      province: address.province || null,
      postal_code: address.postal_code || null,
      country_code: address.country_code,
    }).catch(() => undefined)
  }
  revalidatePath(pathTo("checkout"))
  redirect(afterAddressPath(cart, locale))
}
