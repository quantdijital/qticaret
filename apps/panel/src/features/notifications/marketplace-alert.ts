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

/** The product import's kinds: their alert opens the import screen. */
const IMPORT_TRIGGERS: ReadonlySet<string> = new Set(["import_failed", "import_finished"])

/**
 * The bell's words for a marketplace's trouble (standard §3, grouped by
 * channel, kind and hour): "Trendyol 3 ürünü reddetti", leading to the
 * channel's Sorunlar tab filtered to that kind. Null for any other alert.
 */
export function marketplaceIssueAlert(t: TFunction, data: Record<string, unknown>) {
  const channel = data["channel"]
  // A finished import rings as its own kind (report.ts `marketplace_import`), worded here too
  const kind = data["kind"]
  if (
    (kind !== "marketplace_issue" && kind !== "marketplace_import") ||
    !isMarketplaceChannel(channel)
  ) {
    return null
  }
  const trigger = text(data["trigger"])
  const count = typeof data["count"] === "number" ? data["count"] : 1
  const values = { channel: CHANNEL_NAMES[channel], count }
  // A finished import (contract change 2): how many came, how many failed or wait for the shop
  const finished = trigger === "import_finished"
  const failed = typeof data["failed"] === "number" ? data["failed"] : 0
  const waiting = typeof data["waiting"] === "number" ? data["waiting"] : 0
  // Contract change 4: listings held until the shop picks which stock stands
  const stock = typeof data["stock_waiting"] === "number" ? data["stock_waiting"] : 0
  const finishedText = [
    t("notifications.marketplaceIssue.importFinishedDescription", { failed, waiting }),
    stock > 0 ? t("notifications.marketplaceIssue.importStockWaiting", { count: stock }) : "",
  ]
    .filter(Boolean)
    .join(" ")
  return {
    title: t(`notifications.marketplaceIssue.${trigger}`, {
      ...values,
      defaultValue: t("notifications.marketplaceIssue.other", values),
    }),
    description: finished ? finishedText : t("notifications.marketplaceIssue.description", values),
    Icon: Store,
    tone: URGENT.has(trigger)
      ? "bg-destructive-soft text-destructive-text"
      : finished && failed + waiting + stock === 0
        ? "bg-success-soft text-success-text"
        : "bg-warning-soft text-warning-text",
    // A product import's alert opens its run, where its items are decided or tried again
    link: IMPORT_TRIGGERS.has(trigger)
      ? { to: "/settings/marketplaces/$channel/import" as const, search: {}, params: { channel } }
      : {
          to: CHANNEL_PATHS[channel],
          search: { part: "issues", ...(/^[a-z_]{1,40}$/.test(trigger) ? { trigger } : {}) },
          params: {},
        },
  }
}
