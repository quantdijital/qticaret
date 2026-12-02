import { useMutation } from "@tanstack/react-query"
import { withReauth } from "@/lib/reauth"
import { sdk } from "@/lib/sdk"

/**
 * A marketplace buyer's own KVKK request (D6): the buyer has no customer
 * record, so their orders are found by the phone on the order, or a name
 * with an order number (ours or the marketplace's). Owner and admin; every
 * search is recorded (how many found, never who).
 */

export interface BuyerSearch {
  phone?: string
  name?: string
  order_number?: string
}

/** The search sent: the phone (ten digits at least), or a name with an order number. */
export function buyerSearchOf(draft: Required<BuyerSearch>): BuyerSearch | null {
  const phone = draft.phone.trim()
  const name = draft.name.trim()
  const order = draft.order_number.trim()
  if (phone !== "") {
    return phone.replace(/\D/g, "").length >= 10 ? { phone } : null
  }
  return name !== "" && order !== "" ? { name, order_number: order } : null
}

/** An order the search found; the name only masked. */
export interface FoundBuyerOrder {
  order_id: string
  display_id: number | null
  channel: string
  remote_order_number: string
  created_at: string | null
  name_hint: string | null
  erased: boolean
}

/** A search; its answer is kept only while the page shows it (never cached). */
export function useFindMarketplaceBuyer() {
  return useMutation({
    mutationFn: async (search: BuyerSearch) =>
      (
        await sdk.client.fetch<{ orders: FoundBuyerOrder[] }>("/admin/marketplace-buyers/search", {
          method: "POST",
          body: search,
        })
      ).orders,
    gcTime: 0,
  })
}

/** The orders picked erased (the invoice stays); proved again (428 asks). */
export function useEraseMarketplaceBuyer() {
  return useMutation({
    mutationFn: (orderIds: string[]) =>
      withReauth((extra) =>
        sdk.client.fetch<{ erased: { orders: number } }>("/admin/marketplace-buyers/erase", {
          method: "POST",
          body: { order_ids: orderIds },
          ...extra,
        })
      ),
  })
}
