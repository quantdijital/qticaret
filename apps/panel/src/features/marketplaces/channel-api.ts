import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"
import type { MarketplaceChannel } from "./channels"
import { listingsKeyOf } from "./listings-api"
import type { ListingStatus } from "./listings-api"

/**
 * A channel's pause (adr/0092 §7) and a listing's own price (T-P4): the
 * panel sends the choice; the server keeps the state and works out every
 * price itself.
 */

const rootOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}`

/** `keep`: listings and stock stay as they are; `zero`: 0 stock is sent once. */
export type PauseMode = "keep" | "zero"

const SHOP_PAUSED: ReadonlySet<string> = new Set(["paused", "paused_zero"])

/**
 * What the pause card offers: "Duraklat" while running, "Sürdür" once the
 * shop paused it, nothing when the plan or refused keys stopped it.
 */
export function pauseFaceOf(state: string): "running" | "paused" | "stopped" {
  if (state === "active") {
    return "running"
  }
  return SHOP_PAUSED.has(state) ? "paused" : "stopped"
}

export function useChannelPause(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { pause: true; mode: PauseMode } | { pause: false }) =>
      sdk.client.fetch<{ state: string }>(
        `${rootOf(channel)}/${input.pause ? "pause" : "resume"}`,
        {
          method: "POST",
          body: input.pause ? { mode: input.mode } : {},
        }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: listingsKeyOf(channel) }),
  })
}

/** The listing's own rule, buffer or price; lira amounts in kuruş. */
export interface PriceOverride {
  price_percent?: number
  price_fixed?: number
  price_rounding?: "none" | "whole" | "x90" | "x99"
  stock_buffer?: number
  sale_price?: number
}

export interface ListingPrice {
  variant_id: string
  title: string
  sku: string | null
  status: ListingStatus
  price_override: PriceOverride | null
  /** Kuruş: our price now. */
  base_price: number | null
  /** Kuruş: what the server sends under the rule in force. */
  price: number | null
  last_sent_price: number | null
  /** Kuruş: the marketplace's list price the import kept (contract change 6); absent from an older server. */
  marketplace_list_price?: number | null
  /** Days it is still kept. */
  marketplace_list_days_left?: number | null
}

export const listingPricesQuery = (channel: MarketplaceChannel, productId: string) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "prices", productId],
    queryFn: async () =>
      (
        await sdk.client.fetch<{ listings: ListingPrice[] }>(
          `${rootOf(channel)}/products/${encodeURIComponent(productId)}/listings`
        )
      ).listings,
  })

export function useSavePriceOverride(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { variantId: string; price_override: PriceOverride | null }) =>
      sdk.client.fetch<{ price_override: PriceOverride | null }>(
        `${rootOf(channel)}/listings/${encodeURIComponent(input.variantId)}/price-override`,
        { method: "POST", body: { price_override: input.price_override } }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: listingsKeyOf(channel) }),
  })
}
