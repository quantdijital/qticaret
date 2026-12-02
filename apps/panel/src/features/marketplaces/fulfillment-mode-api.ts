import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { listingsKeyOf } from "@/features/marketplaces/listings-api"
import { sdk } from "@/lib/sdk"

/** How a marketplace order's packages go (T-P7a). */
export const FULFILLMENT_MODES = ["marketplace_label", "own_carrier"] as const
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number]

export interface FulfillmentModeAnswer {
  mode: FulfillmentMode
  /** The ways this channel takes; the panel shows the others closed. */
  modes: FulfillmentMode[]
}

const pathOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}/listing-settings`

interface SettingsAnswer {
  settings: { fulfillment_mode?: FulfillmentMode }
  fulfillment_modes?: FulfillmentMode[]
}

const answerOf = (answer: SettingsAnswer): FulfillmentModeAnswer => ({
  mode: answer.settings.fulfillment_mode ?? "marketplace_label",
  modes: answer.fulfillment_modes ?? ["marketplace_label"],
})

/** `GET .../listing-settings`: the channel's parcel way and the ways it takes. */
export const fulfillmentModeQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "fulfillment-mode"],
    queryFn: async () => answerOf(await sdk.client.fetch<SettingsAnswer>(pathOf(channel))),
  })

/** Saves the parcel way alone; a way the channel lacks is refused (400). */
export function useSaveFulfillmentMode(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (mode: FulfillmentMode) =>
      answerOf(
        await sdk.client.fetch<SettingsAnswer>(pathOf(channel), {
          method: "POST",
          body: { fulfillment_mode: mode },
        })
      ),
    onSettled: () => client.invalidateQueries({ queryKey: listingsKeyOf(channel) }),
  })
}
