import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../lib/logging"
import { currentInstance } from "../lib/marketplaces/gate"
import { ALWAYS_INSTANT, ISSUE_TRIGGERS } from "../lib/marketplaces/issues"
import type { IssueTrigger } from "../lib/marketplaces/issues"
import { MARKETPLACE_CHANNELS } from "../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../lib/marketplaces/types"
import { PLATFORM_SETTINGS_MODULE } from "../modules/platform-settings"
import type { NotificationSettings } from "../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../modules/platform-settings/service"
import { marketplaceOf } from "../workflows/marketplace/catalog"
import { CHANNEL_NAMES } from "../workflows/marketplace/issues"
import { alertStaff } from "../workflows/messaging/staff"

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The marketplace issues' daily summary (docs/entegrasyonlar/pazaryeri-
 * standardi.md §3, §7 decision 4), when the shop chose "günlük özet": the
 * last day's issues not yet summed up, counted by channel and kind, in one
 * e-mail; the kinds always e-mailed at once are not repeated. Nothing in
 * the other modes. Once a day: the e-mail's key is the day.
 */
export default async function marketplaceIssueDigest(container: MedusaContainer) {
  try {
    const settings = (await container
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .getSection("notifications")) as unknown as NotificationSettings
    if (settings.alert_marketplace_issues !== "daily") {
      return
    }
    const now = new Date()
    const marketplace = marketplaceOf(container)
    if (!(await boundHere(marketplace))) {
      // A copy restored from a backup sends the shop no summary of the original's issues (review D3)
      return
    }
    const rows = await marketplace.listMarketplaceIssues(
      {
        digested_at: null,
        last_seen_at: { $gte: new Date(now.getTime() - DAY_MS) },
        trigger_type: ISSUE_TRIGGERS.filter((trigger) => !ALWAYS_INSTANT.has(trigger)),
      },
      { select: ["id", "channel", "trigger_type"], take: 5000 }
    )
    if (rows.length === 0) {
      return
    }
    const counts = new Map<string, number>()
    for (const row of rows) {
      const key = `${row.channel}|${row.trigger_type}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const lines = [...counts]
      .filter(([key]) =>
        (MARKETPLACE_CHANNELS as readonly string[]).includes(key.split("|")[0] ?? "")
      )
      .map(([key, count]) => {
        const [channel, trigger] = key.split("|") as [MarketplaceChannelName, IssueTrigger]
        return `${CHANNEL_NAMES[channel]}|${trigger}|${String(count)}`
      })
    await alertStaff(container, {
      template: "staff.marketplace_issues",
      resource_id: `digest:${now.toISOString().slice(0, 10)}`,
      extra: { digest: "1", channel: "", lines: lines.join(";"), remote_text: "" },
      // Every marketplace kind has one reader rule (lib/notifications/access.ts): the bell's
      audience: { trigger: `marketplaces.${rows[0]?.trigger_type ?? "credentials_invalid"}` },
    })
    await marketplace.updateMarketplaceIssues({
      selector: { id: rows.map((row) => row.id) },
      data: { digested_at: now },
    })
  } catch (error) {
    logger.warn({ event: "marketplaces.issue_digest_failed", err: errorSummary(error) })
  }
}

/** Whether any channel is bound to this instance: elsewhere the issues are not ours to tell. */
export async function boundHere(
  marketplace: Pick<ReturnType<typeof marketplaceOf>, "gate">,
  instance: string = currentInstance()
): Promise<boolean> {
  for (const channel of MARKETPLACE_CHANNELS) {
    if ((await marketplace.gate(channel))?.bound_instance === instance) {
      return true
    }
  }
  return false
}

export const config = {
  name: "marketplace-issue-digest",
  // Every morning at 08:10, before the shop's day
  schedule: "10 8 * * *",
}
