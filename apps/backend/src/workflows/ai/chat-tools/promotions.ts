import { z } from "@medusajs/framework/zod"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import { readOutput } from "../../../lib/ai/chat/tools/types"
import type { ChatTool, Text } from "../../../lib/ai/chat/tools/types"
import { promotionBoard } from "../../promotions/code-batch-reads"

/**
 * The shop's discounts as a chat tool (adr/0093 Ek 2026-12-07): the list
 * `GET /admin/promotion-board` gives (single-use code batches and payment
 * links' codes left out, as there): each code, its state, its discount,
 * how often it was used against its limit and when its campaign ends.
 * The revenue a code brought is sales_report's `promotions` list.
 */

const FIELDS = [
  "id",
  "code",
  "status",
  "is_automatic",
  "limit",
  "used",
  "application_method.type",
  "application_method.value",
  "application_method.currency_code",
  "campaign.starts_at",
  "campaign.ends_at",
]
// A shop runs a handful at a time: one read holds them, as the panel's list
const TAKE = 200
const ENDING_SOON_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

interface PromotionRow {
  code?: string | null
  status?: string | null
  is_automatic?: boolean | null
  limit?: number | null
  used?: number | null
  application_method?: {
    type?: string | null
    value?: number | string | null
    currency_code?: string | null
  } | null
  campaign?: { starts_at?: string | Date | null; ends_at?: string | Date | null } | null
}

const STATUS: Readonly<Record<string, Text>> = {
  active: { tr: "Etkin", en: "Active" },
  draft: { tr: "Taslak", en: "Draft" },
  inactive: { tr: "Kapalı", en: "Inactive" },
}

const discountOf = (row: PromotionRow): string | null => {
  const method = row.application_method
  const value = Number(method?.value)
  if (!method || !Number.isFinite(value)) {
    return null
  }
  return method.type === "percentage"
    ? `%${String(value)}`
    : `${String(value)} ${(method.currency_code ?? "").toUpperCase()}`.trim()
}

const PromotionsInput = z
  .object({
    status: z
      .enum(["active", "all"])
      .default("active")
      .describe("active: the codes working now (default); all: drafts and closed ones too."),
  })
  .strict()

export const promotionsListTool: ChatTool<z.infer<typeof PromotionsInput>> = {
  id: "promotions_list",
  kind: "read",
  route: "/admin/promotion-board",
  description: `The shop's discount codes and automatic discounts now: code, state, discount (percent or amount), times used against its limit, and when its campaign starts and ends; how many end within ${String(ENDING_SOON_DAYS)} days. For the sales a code brought in a period use sales_report (promotions).`,
  input: PromotionsInput,
  run: async (context, input) => {
    const board = await promotionBoard(context.scope, FIELDS, TAKE)
    const all = board.promotions as unknown as PromotionRow[]
    const now = Date.now()
    const endsIn = (row: PromotionRow) => {
      const end = row.campaign?.ends_at ? new Date(row.campaign.ends_at).getTime() : NaN
      return Number.isNaN(end) ? null : end - now
    }
    const rows = input.status === "all" ? all : all.filter((row) => row.status === "active")
    const byStatus: Record<string, number> = {}
    for (const row of all) {
      const key = row.status ?? "unknown"
      byStatus[key] = (byStatus[key] ?? 0) + 1
    }
    const { locale } = context
    return readOutput(
      context,
      {
        as_of: "now",
        promotions_by_status: byStatus,
        active_ending_within_days: {
          days: ENDING_SOON_DAYS,
          count: all.filter((row) => {
            const left = endsIn(row)
            return (
              row.status === "active" &&
              left !== null &&
              left >= 0 &&
              left <= ENDING_SOON_DAYS * DAY_MS
            )
          }).length,
        },
        ...(board.limited ? { capped: `only the newest ${String(TAKE)} are listed` } : {}),
      },
      [
        datasetOf(
          locale,
          {
            name: "promotions",
            about: "Discount codes and automatic discounts, the newest first.",
            columns: [
              {
                key: "code",
                tr: "Kod",
                en: "Code",
                format: "text",
                from: (row) =>
                  (row as PromotionRow).is_automatic
                    ? `${(row as PromotionRow).code ?? ""} (${locale === "tr" ? "otomatik" : "automatic"})`
                    : row["code"],
              },
              {
                key: "status",
                tr: "Durum",
                en: "Status",
                format: "text",
                from: (row) => STATUS[String(row["status"])]?.[locale] ?? row["status"],
              },
              {
                key: "discount",
                tr: "İndirim",
                en: "Discount",
                format: "text",
                from: (row) => discountOf(row),
              },
              { key: "used", tr: "Kullanım", en: "Used", format: "number" },
              { key: "limit", tr: "Limit", en: "Limit", format: "number" },
              {
                key: "starts_at",
                tr: "Başlangıç",
                en: "Starts",
                format: "date",
                from: (row) => (row as PromotionRow).campaign?.starts_at ?? null,
              },
              {
                key: "ends_at",
                tr: "Bitiş",
                en: "Ends",
                format: "date",
                from: (row) => (row as PromotionRow).campaign?.ends_at ?? null,
              },
            ],
          },
          rows
        ),
      ]
    )
  },
}
