import { z } from "@medusajs/framework/zod"
import { windowOf } from "../../../api/admin/dashboard/overview/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import {
  INVALID_RANGE,
  RANGE_FIELDS,
  periodOf,
  rangeOfInput,
  readOutput,
} from "../../../lib/ai/chat/tools/types"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import { CHANNELS } from "../../../lib/marketplaces/channels"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { marketplaceOf } from "../../marketplace/catalog"
import { readStatus } from "../../marketplace/status"

/**
 * The marketplace channels as a chat tool (adr/0093 Ek 2026-12-07): per
 * channel the shop has bought and turned on, what its tabs' head lines
 * say (`GET /admin/marketplaces/:channel/status`): state, open problems
 * by our code, stalled syncs, the period's orders, and the buyers'
 * questions and returns waiting. Our codes and counts: never the
 * marketplace's sentence (it may name an order's details), a buyer, a
 * question's words or a sync's error text.
 */

// Rows read at most per channel (docs/04: bulk reads are bounded)
const MAX_ROWS_READ = 5000

const ORDER_STATES_SOLD = new Set(["open", "awaiting", "importing", "unmatched", "failed"])

const RangeInput = z.object(RANGE_FIELDS).strict()

const channelNames = Object.keys(CHANNELS) as MarketplaceChannelName[]

export const marketplaceStatusTool: ChatTool<z.infer<typeof RangeInput>> = {
  id: "marketplace_status",
  kind: "read",
  route: "/admin/marketplaces/:channel/status",
  anyFlag: channelNames.map((channel) => CHANNELS[channel].flag),
  description:
    "The marketplace channels the shop sells on (e.g. Trendyol, n11), one row each: its state, open problems (and how many per problem code), stalled syncs, the orders that came from it in a period with their total, and buyers' questions and return claims waiting for the shop. Counts and codes only.",
  input: RangeInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const window = windowOf(range)
    const settings = context.scope.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    const on = (
      await Promise.all(
        channelNames.map(async (channel) =>
          (await settings.isFeatureEnabled(CHANNELS[channel].flag)) ? channel : null
        )
      )
    ).filter((channel): channel is MarketplaceChannelName => channel !== null)
    const marketplace = marketplaceOf(context.scope)
    const rows = await Promise.all(
      on.map(async (channel) => {
        const where = { channel, market: DEFAULT_MARKET }
        const [status, issues, orders, [, questions], [, claims]] = await Promise.all([
          readStatus(context.scope, channel),
          marketplace.listMarketplaceIssues(
            { ...where, resolved_at: null },
            { select: ["code"], take: MAX_ROWS_READ }
          ),
          marketplace.listMarketplaceOrders(
            { ...where, created_at: { $gte: window.from, $lt: window.to } },
            { select: ["state", "remote_total"], take: MAX_ROWS_READ }
          ),
          marketplace.listAndCountMarketplaceQuestions(
            { ...where, status: "waiting" },
            { select: ["id"], take: 1 }
          ),
          marketplace.listAndCountMarketplaceClaims(
            { channel, status: "waiting" },
            { select: ["id"], take: 1 }
          ),
        ])
        const codes: Record<string, number> = {}
        for (const issue of issues as { code: string }[]) {
          codes[issue.code] = (codes[issue.code] ?? 0) + 1
        }
        const sold = (orders as { state: string; remote_total: unknown }[]).filter((order) =>
          ORDER_STATES_SOLD.has(order.state)
        )
        const kurus = sold.reduce((sum, order) => sum + Number(order.remote_total ?? 0), 0)
        return {
          channel,
          state: status.state,
          open_issues: status.open_issues,
          issue_codes: Object.entries(codes)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([code, count]) => `${code} (${String(count)})`)
            .join(", "),
          stalled_syncs: status.syncs
            .filter((sync) => sync.stalled)
            .map((sync) => sync.kind)
            .join(", "),
          orders: sold.length,
          sales: Math.round(kurus) / 100,
          cancelled_orders: orders.length - sold.length,
          questions_waiting: questions,
          claims_waiting: claims,
        }
      })
    )
    return readOutput(
      context,
      {
        period: periodOf(window),
        currency: "TRY",
        channels_on: on,
        ...(on.length === 0 ? { note: "no marketplace channel is on for this shop" } : {}),
      },
      [
        datasetOf(
          context.locale,
          {
            name: "marketplace_channels",
            about:
              "One row per channel: state, open problems (top codes), stalled syncs, the period's orders and sales, what waits for the shop.",
            columns: [
              { key: "channel", tr: "Kanal", en: "Channel", format: "text" },
              { key: "state", tr: "Durum", en: "State", format: "text" },
              { key: "open_issues", tr: "Açık sorun", en: "Open issues", format: "number" },
              { key: "issue_codes", tr: "Sorun kodları", en: "Issue codes", format: "text" },
              { key: "stalled_syncs", tr: "Duran eşitleme", en: "Stalled syncs", format: "text" },
              { key: "orders", tr: "Sipariş", en: "Orders", format: "number" },
              { key: "sales", tr: "Satış", en: "Sales", format: "money" },
              { key: "cancelled_orders", tr: "İptal", en: "Cancelled", format: "number" },
              { key: "questions_waiting", tr: "Bekleyen soru", en: "Questions", format: "number" },
              { key: "claims_waiting", tr: "Bekleyen iade", en: "Claims", format: "number" },
            ],
            currency: "TRY",
          },
          rows
        ),
      ]
    )
  },
}
