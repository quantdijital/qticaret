import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { CHANNEL_NAMES, CHANNEL_PATHS, soldChannels } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { useFeatureLookup } from "@/features/settings/api/features"

/**
 * The channels the package sells, one link each, above a channel's page:
 * Settings has one "Pazaryerleri" entry and each channel is its own page.
 * Drawn only when there is another channel to go to.
 */
export function ChannelSwitch({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const sold = soldChannels(useFeatureLookup())
  if (sold.length === 0 || (sold.length === 1 && sold[0] === channel)) {
    return null
  }
  return (
    <nav aria-label={t("marketplaces.channels")} className="flex flex-wrap gap-2">
      {sold.map((each) => (
        <Link
          key={each}
          to={CHANNEL_PATHS[each]}
          aria-current={each === channel ? "page" : undefined}
          className="rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-muted aria-[current=page]:border-primary aria-[current=page]:font-medium"
        >
          {CHANNEL_NAMES[each]}
        </Link>
      ))}
    </nav>
  )
}
