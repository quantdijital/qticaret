import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

/** A variant's international price (docs/24 D2-1); amounts as Medusa writes them (19.99). */
export interface ForeignPriceVariant {
  id: string
  title: string | null
  sku: string | null
  /** The newest rate's price; null before a run or without a lira price. */
  rate_price: number | null
  /** The hand-set price; null when the rate's is used. */
  manual: number | null
}

export interface ForeignPrices {
  currency_code: string
  international_sales: boolean
  /** The newest rate's day (YYYY-MM-DD); null before a run. */
  rate_date: string | null
  variants: ForeignPriceVariant[]
}

const path = (productId: string) =>
  `/admin/products/${encodeURIComponent(productId)}/foreign-prices`

/** `GET /admin/products/:id/foreign-prices`: each variant's rate price and hand-set price. */
export const foreignPricesQuery = (productId: string) =>
  queryOptions({
    queryKey: ["products", "foreign-prices", productId],
    queryFn: () => sdk.client.fetch<ForeignPrices>(path(productId)),
  })

export type ForeignPriceChange =
  | { variant_id: string; currency_code: string; amount: number }
  | { variant_id: string; currency_code: string; amount: null }

/**
 * A variant's hand-set price set (whole cents) or cleared (`amount`
 * null: back to the rate's price at once). Answers as the read.
 */
export function useSetForeignPrice(productId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (change: ForeignPriceChange) => {
      const url = `${path(productId)}/${encodeURIComponent(change.variant_id)}`
      return change.amount === null
        ? sdk.client.fetch<ForeignPrices>(url, {
            method: "DELETE",
            query: { currency_code: change.currency_code },
          })
        : sdk.client.fetch<ForeignPrices>(url, {
            method: "POST",
            body: { currency_code: change.currency_code, amount: change.amount },
          })
    },
    onSuccess: (answer) => {
      client.setQueryData(foreignPricesQuery(productId).queryKey, answer)
    },
  })
}
