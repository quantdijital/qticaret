import { Store } from "lucide-react"
import type { TFunction } from "i18next"
import {
  CHANNEL_NAMES,
  CHANNEL_PATHS,
  isMarketplaceChannel,
} from "@/features/marketplaces/channels"

const text = (value: unknown): string => (typeof value === "string" ? value : "")

// A listing the shop must fix, or an order waiting: red; the rest amber
const URGENT: ReadonlySet<string> = new Set([
  "listing_rejected",
  "listing_invalid",
  "order_import_failed",
  "oversold",
  "credentials_invalid",
  "access_forbidden",
])

/**
 * The bell's words for a marketplace's trouble (standard §3, grouped by
 * channel, kind and hour): "Trendyol 3 ürünü reddetti", leading to the
 * channel's Sorunlar tab filtered to that kind. Null for any other alert.
 */
export function marketplaceIssueAlert(t: TFunction, data: Record<string, unknown>) {
  const channel = data["channel"]
  if (data["kind"] !== "marketplace_issue" || !isMarketplaceChannel(channel)) {
    return null
  }
  const trigger = text(data["trigger"])
  const count = typeof data["count"] === "number" ? data["count"] : 1
  const values = { channel: CHANNEL_NAMES[channel], count }
  return {
    title: t(`notifications.marketplaceIssue.${trigger}`, {
      ...values,
      defaultValue: t("notifications.marketplaceIssue.other", values),
    }),
    description: t("notifications.marketplaceIssue.description", values),
    Icon: Store,
    tone: URGENT.has(trigger)
      ? "bg-destructive-soft text-destructive-text"
      : "bg-warning-soft text-warning-text",
    link: {
      to: CHANNEL_PATHS[channel],
      search: { part: "issues", ...(/^[a-z_]{1,40}$/.test(trigger) ? { trigger } : {}) },
      params: {},
    },
  }
}
