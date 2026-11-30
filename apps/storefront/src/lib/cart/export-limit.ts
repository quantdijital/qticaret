import "server-only"
import { isStoreApiError } from "../store-api/errors"
import { storeGet } from "../store-api/server"

/**
 * Whether a foreign-currency cart is past micro-export's per-shipment
 * limits (`GET /store/carts/:id/export-limit`, docs/24 D2-5), as the
 * backend works it out; never weighed here. A lira cart is not asked (a
 * Turkish page makes no call); false when the backend does not answer.
 */
export async function cartPastExportLimit(
  cart: { id: string; currency_code?: string | null } | null | undefined
): Promise<boolean> {
  const currency = cart?.currency_code?.toLowerCase()
  if (!cart || !currency || currency === "try") {
    return false
  }
  try {
    const { export_limit: limit } = await storeGet<{ export_limit?: { exceeded?: boolean } }>(
      `/store/carts/${encodeURIComponent(cart.id)}/export-limit`
    )
    return limit?.exceeded === true
  } catch (error) {
    if (isStoreApiError(error)) {
      return false
    }
    throw error
  }
}
