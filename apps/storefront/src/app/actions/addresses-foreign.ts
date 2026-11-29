"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import type { ActionResult } from "@qticaret/ui"
import { currentCustomer, rememberAddress } from "@/lib/account/auth"
import { foreignBookAddressFromForm } from "@/lib/account/foreign-book"
import { requestLocale } from "@/lib/i18n/request"
import { isStoreApiError } from "@/lib/store-api/errors"
import { regionCountries, requestMarket } from "@/lib/store-api/market"
import { storePost } from "@/lib/store-api/server"
import { pathTo, routeTo } from "@qticaret/ui/routes"

/**
 * A foreign address in the signed-in customer's book (docs/24 §3 D1),
 * added or, with `id`, changed: only on a page abroad while the shop sells
 * there, the country one of the international region's (never Turkey),
 * checked by the checkout's own rules. A Turkish address is the Turkish
 * page's form (`addAddress`). Medusa checks a changed address is theirs.
 */
export async function saveForeignBookAddress(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const locale = await requestLocale()
  const customer = await currentCustomer()
  if (!customer) {
    redirect(
      `${routeTo("accountLogin", locale)}?sonra=${encodeURIComponent(routeTo("accountAddresses", locale))}`
    )
  }
  const market = await requestMarket()
  if (!market.international) {
    return { ok: false, error: "checkout.address_invalid" }
  }
  const parsed = foreignBookAddressFromForm(form, await regionCountries(market.regionId))
  if (!parsed.ok) {
    return { ok: false, error: parsed.error }
  }
  try {
    if (parsed.id) {
      await storePost(
        `/store/customers/me/addresses/${encodeURIComponent(parsed.id)}`,
        parsed.address
      )
    } else {
      await rememberAddress(parsed.address)
    }
  } catch (error) {
    if (!isStoreApiError(error)) {
      throw error
    }
    return { ok: false, error: "checkout.address_invalid" }
  }
  revalidatePath(pathTo("accountAddresses"))
  redirect(routeTo("accountAddresses", locale))
}
