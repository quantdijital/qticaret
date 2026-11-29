import "server-only"
import { isStoreApiError } from "../store-api/errors"
import { liraRegion, requestMarket } from "../store-api/market"
import { storePost } from "../store-api/server"
import { regionMoveOf } from "./market-region"
import { isPaymentLinkCart } from "./payment-link"

/**
 * The cart's region set to the URL's market as something goes in (docs/24
 * D1-5): a cart made on a Turkish page moves to the international region
 * on `/en` while the shop sells abroad, and back. Medusa prices its lines
 * again in the new currency (the server's, never ours). A refusal keeps it
 * where it is: a Turkish address stays in lira (`international.
 * turkey_address_in_lira`), a closed market takes no cart.
 */
export async function alignCartMarket(cart: {
  id: string
  region_id?: string
  metadata?: Record<string, unknown> | null
}): Promise<void> {
  // A payment link's cart is the shop's, priced as it set it (adr/0051): never moved
  if (isPaymentLinkCart(cart.metadata)) {
    return
  }
  const target = regionMoveOf(cart.region_id, (await requestMarket()).regionId)
  if (!target) {
    return
  }
  await storePost(`/store/carts/${encodeURIComponent(cart.id)}`, { region_id: target }).catch(
    (error: unknown) => {
      if (!isStoreApiError(error)) {
        throw error
      }
    }
  )
}

/**
 * A Turkish delivery address's cart in lira (docs/24 §8.2 rule 1): the
 * address form takes Turkish addresses only, so a cart in another region
 * moves to the lira region before the address goes on (the backend
 * refuses a Turkish address in a foreign currency). Answers whether it moved.
 */
export async function cartToLira(cart: {
  id: string
  region_id?: string
  currency_code?: string
  metadata?: Record<string, unknown> | null
}): Promise<boolean> {
  // A payment link's cart is the shop's, priced as it set it (adr/0051): never moved
  if (isPaymentLinkCart(cart.metadata)) {
    return false
  }
  const lira = await liraRegion()
  const target = regionMoveOf(cart.region_id, lira.id)
  if (!target || cart.currency_code?.toLowerCase() === lira.currency_code) {
    return false
  }
  await storePost(`/store/carts/${encodeURIComponent(cart.id)}`, { region_id: target })
  return true
}
