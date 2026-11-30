import { useTranslation } from "react-i18next"
import { StatCard } from "@qticaret/admin-ui/patterns/stat-card"
import { formatCount, formatPercent } from "@qticaret/admin-ui/lib/format"
import type { Engagement } from "./api"

const E = "emailMetrics"

/**
 * One campaign's or automation's opens and clicks (docs/27 M5): measured
 * sent, delivered where known, distinct opened and clicked with their
 * rates, clicks among the opened. Estimates, and said so.
 */
export function EngagementTiles({ engagement }: { engagement: Engagement }) {
  const { t } = useTranslation()
  const rate = (value: number | null) =>
    value === null ? undefined : t(`${E}.rate`, { rate: formatPercent(value) })
  const tiles: { key: string; value: string; hint?: string | undefined }[] = [
    { key: "sent", value: formatCount(engagement.sent) },
    ...(engagement.delivered === null
      ? []
      : [{ key: "delivered", value: formatCount(engagement.delivered) }]),
    { key: "opened", value: formatCount(engagement.opened), hint: rate(engagement.open_rate) },
    { key: "clicked", value: formatCount(engagement.clicked), hint: rate(engagement.click_rate) },
    {
      key: "clickToOpen",
      value: engagement.click_to_open === null ? "—" : formatPercent(engagement.click_to_open),
    },
  ]
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {tiles.map((tile) => (
        <StatCard
          key={tile.key}
          label={t(`${E}.tiles.${tile.key}`)}
          value={tile.value}
          {...(tile.hint ? { hint: tile.hint } : {})}
        />
      ))}
    </dl>
  )
}
