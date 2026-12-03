import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { CHANNEL_NAMES, CHANNEL_FLAGS, soldChannels } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { badgeOf } from "@/features/marketplaces/listing-state"
import type { ProductListingState } from "@/features/marketplaces/listings-api"
import { useListingState } from "@/features/marketplaces/listing-states-batch"
import { useFeatureLookup } from "@/features/settings/api/features"

const L = "marketplaces.listing"

/**
 * A product's state on a channel in one word (standard §3), "değişiklik
 * var" and "pazaryerinde farklı" beside it; on hover the last problem.
 * `channel` names the marketplace in front (the product list and detail).
 */
export function ListingBadge({
  state,
  channel,
}: {
  state: ProductListingState | null | undefined
  channel?: MarketplaceChannel
}) {
  const { t } = useTranslation()
  const badge = badgeOf(state)
  if (!badge) {
    return null
  }
  // A draft the import adopted waits for the stock choice, not for a send (walk UX)
  const word =
    badge.status === "draft" && (state?.stock_waiting ?? 0) > 0
      ? t(`${L}.stockWaiting`)
      : t(`${L}.statuses.${badge.status}`)
  const hint = badge.lastIssue
    ? t(`${L}.lastIssue`, {
        issue: t(`marketplaces.issueCodes.${badge.lastIssue}`, { defaultValue: badge.lastIssue }),
      })
    : undefined
  return (
    <span className="inline-flex flex-wrap items-center gap-1" title={hint}>
      <StatusBadge tone={badge.tone}>
        {channel ? `${CHANNEL_NAMES[channel]} · ${word}` : word}
      </StatusBadge>
      {badge.dirty ? <StatusBadge tone="warning">{t(`${L}.dirty`)}</StatusBadge> : null}
      {badge.remoteDiffers ? (
        <StatusBadge tone="neutral">{t(`${L}.remoteDiffers`)}</StatusBadge>
      ) : null}
    </span>
  )
}

function ChannelBadge({ channel, productId }: { channel: MarketplaceChannel; productId: string }) {
  const state = useListingState(channel, productId, true)
  return <ListingBadge state={state.data} channel={channel} />
}

/**
 * The product's badge on each channel the package sells (the product list
 * and detail); nothing without a channel flag, nor for a product never
 * listed there.
 */
export function ProductChannelBadges({ productId }: { productId: string }) {
  const channels = soldChannels(useFeatureLookup())
  if (channels.length === 0) {
    return null
  }
  return (
    <>
      {channels.map((channel) => (
        <ChannelBadge key={CHANNEL_FLAGS[channel]} channel={channel} productId={productId} />
      ))}
    </>
  )
}
