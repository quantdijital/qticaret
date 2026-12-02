import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../../lib/logging"
import { issueEmailTiming, issueGroupKey } from "../../lib/marketplaces/issues"
import type { IssueTrigger } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { notificationText } from "../../lib/notifications/messages"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { NotificationSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { alertStaff } from "../messaging/staff"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import type MarketplaceModuleService from "../../modules/marketplace/service"

type Container = Pick<MedusaContainer, "resolve">

const marketplaceOf = (container: Container) =>
  container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)

export const CHANNEL_NAMES: Readonly<Record<MarketplaceChannelName, string>> = {
  trendyol: "Trendyol",
  n11: "N11",
}

/**
 * The one way a marketplace failure reaches the shop (docs/entegrasyonlar/
 * pazaryeri-standardi.md §3): the issue rows (the Issues tab, "try
 * again"), then per kind one bell alert a channel and hour, and the
 * e-mail the shop chose (grouped at once by default, a daily summary, or
 * none; an order that did not come in is e-mailed at once unless e-mail
 * is off). An issue seen again in a group already told is not told again.
 * Never fails what raised it.
 */
export async function reportIssues(
  container: Container,
  channel: MarketplaceChannelName,
  items: readonly IssueInput[],
  at: Date = new Date()
): Promise<void> {
  if (items.length === 0) {
    return
  }
  const marketplace = marketplaceOf(container)
  let recorded
  try {
    recorded = await marketplace.recordIssues(channel, items, at)
  } catch (error) {
    logger.warn({ event: "marketplaces.issue_record_failed", channel, err: errorSummary(error) })
    return
  }
  const byTrigger = new Map<IssueTrigger, { ids: string[]; text: string | null }>()
  for (const [index, row] of recorded.entries()) {
    const groupKey = issueGroupKey(channel, DEFAULT_MARKET, row.trigger_type, at)
    if (row.notified_group_key === groupKey) {
      continue
    }
    const group = byTrigger.get(row.trigger_type) ?? { ids: [], text: null }
    group.ids.push(row.id)
    const text = items[index]?.issue.text
    group.text ??= text === undefined || text === "" ? null : text
    byTrigger.set(row.trigger_type, group)
  }
  if (byTrigger.size === 0) {
    return
  }
  const mode = await emailMode(container)
  for (const [trigger, group] of byTrigger) {
    const groupKey = issueGroupKey(channel, DEFAULT_MARKET, trigger, at)
    await tell(container, { channel, trigger, groupKey, count: group.ids.length })
    if (issueEmailTiming(mode, trigger) === "now") {
      const counts = {
        digest: "0",
        channel: CHANNEL_NAMES[channel],
        lines: `${CHANNEL_NAMES[channel]}|${trigger}|${String(group.ids.length)}`,
      }
      // The bell's readers only; a read-only member gets the code and counts (review D4)
      await alertStaff(container, {
        template: "staff.marketplace_issues",
        resource_id: groupKey,
        extra: { ...counts, remote_text: group.text ?? "" },
        audience: {
          trigger: `marketplaces.${trigger}`,
          readonly_extra: { ...counts, remote_text: "" },
        },
      })
    }
    try {
      await marketplace.updateMarketplaceIssues({
        selector: { id: group.ids },
        data: { notified_group_key: groupKey },
      })
    } catch (error) {
      logger.warn({ event: "marketplaces.issue_mark_failed", channel, err: errorSummary(error) })
    }
  }
}

async function emailMode(
  container: Container
): Promise<NotificationSettings["alert_marketplace_issues"]> {
  try {
    const settings = (await container
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .getSection("notifications")) as unknown as NotificationSettings
    return settings.alert_marketplace_issues
  } catch {
    return "instant"
  }
}

/** The bell, once per group (Medusa keeps one notification per idempotency key). */
async function tell(
  container: Container,
  input: { channel: MarketplaceChannelName; trigger: IssueTrigger; groupKey: string; count: number }
): Promise<void> {
  const name = CHANNEL_NAMES[input.channel]
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      trigger_type: `marketplaces.${input.trigger}`,
      resource_id: input.channel,
      resource_type: "marketplace_channel",
      idempotency_key: `marketplaces.${input.groupKey}`,
      data: {
        kind: "marketplace_issue",
        channel: input.channel,
        trigger: input.trigger,
        group_key: input.groupKey,
        count: input.count,
        ...notificationText(`marketplaces.${input.trigger}`, { channel: name, count: input.count }),
      },
    })
  } catch (error) {
    logger.warn({
      event: "marketplaces.issue_alert_failed",
      channel: input.channel,
      trigger: input.trigger,
      err: errorSummary(error),
    })
  }
}

/**
 * A claim's news (T-P8): new claims, or claims the marketplace soon
 * accepts by itself. Not a failure, so no issue row (the Returns tab is
 * the list): the bell once a channel, kind and hour, and the e-mail the
 * shop chose, as the issues. Never fails the run.
 */
export async function alertClaims(
  container: Container,
  channel: MarketplaceChannelName,
  trigger: "claim_new" | "claim_deadline",
  count: number,
  at: Date = new Date()
): Promise<void> {
  if (count <= 0) {
    return
  }
  const groupKey = issueGroupKey(channel, DEFAULT_MARKET, trigger, at)
  await tell(container, { channel, trigger, groupKey, count })
  try {
    if (issueEmailTiming(await emailMode(container), trigger) === "now") {
      const counts = {
        digest: "0",
        channel: CHANNEL_NAMES[channel],
        lines: `${CHANNEL_NAMES[channel]}|${trigger}|${String(count)}`,
      }
      await alertStaff(container, {
        template: "staff.marketplace_issues",
        resource_id: groupKey,
        extra: { ...counts, remote_text: "" },
        audience: {
          trigger: `marketplaces.${trigger}`,
          readonly_extra: { ...counts, remote_text: "" },
        },
      })
    }
  } catch (error) {
    logger.warn({ event: "marketplaces.claim_alert_failed", channel, err: errorSummary(error) })
  }
}
