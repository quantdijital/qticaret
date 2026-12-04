import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import {
  REMINDER_SUMMARY_DAYS,
  readCartReminderSummary,
} from "../../../api/admin/cart-reminders/summary/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import { percentOf } from "../../../lib/ai/chat/tools/labels"
import { readOutput } from "../../../lib/ai/chat/tools/types"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import { decide } from "../../../lib/staff/permissions"
import { ABANDONED_AFTER_MS, ABANDONED_WINDOW_DAYS } from "../../marketing/abandoned-cart-facts"
import { ABANDONED_CARTS_WHERE } from "../../marketing/abandoned-cart-reads"

/**
 * Carts left behind as a chat tool (adr/0093 Ek 2026-12-07): the carts
 * `GET /admin/abandoned-carts` lists, counted and valued by one bound
 * query over the same conditions, with what the reminders did. Totals
 * per currency only: no shopper, no address, no cart is named.
 */

const DAY_MS = 24 * 60 * 60 * 1000

interface CurrencyRow {
  currency: string
  carts: number
  signed_in: number
  lines_value: number | string | null
}

/** The window's carts per currency: how many, how many by a signed-in customer, their lines' value. */
export async function abandonedCartTotals(
  knex: Knex,
  now = new Date()
): Promise<{ currency: string; carts: number; signed_in: number; lines_value: number }[]> {
  const window = [
    new Date(now.getTime() - ABANDONED_AFTER_MS),
    new Date(now.getTime() - ABANDONED_WINDOW_DAYS * DAY_MS),
  ]
  const { rows } = await knex.raw<{ rows: CurrencyRow[] }>(
    `SELECT upper(c.currency_code) AS currency,
            count(*)::int AS carts,
            count(c.customer_id)::int AS signed_in,
            COALESCE(sum((SELECT sum(li.unit_price * li.quantity)
                             FROM cart_line_item li
                            WHERE li.cart_id = c.id AND li.deleted_at IS NULL)), 0) AS lines_value
     ${ABANDONED_CARTS_WHERE}
     GROUP BY upper(c.currency_code)
     ORDER BY carts DESC`,
    window
  )
  return rows.map((row) => ({
    currency: row.currency,
    carts: row.carts,
    signed_in: row.signed_in,
    lines_value: Math.round(Number(row.lines_value ?? 0) * 100) / 100,
  }))
}

const NoInput = z.object({}).strict()

export const abandonedCartsTool: ChatTool<z.infer<typeof NoInput>> = {
  id: "abandoned_carts_report",
  kind: "read",
  route: "/admin/abandoned-carts",
  description: `Carts left behind in the last ${String(ABANDONED_WINDOW_DAYS)} days (untouched for an hour, the shopper reachable, no order since): how many and their lines' value per currency, how many by a signed-in customer, and what the cart reminders of the last ${String(REMINDER_SUMMARY_DAYS)} days did (sent, came back to the cart, became an order). Fixed window: it takes no period. No shopper is named.`,
  input: NoInput,
  run: async (context) => {
    const knex = context.scope.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
    const reminders = decide(context.role, "GET", "/admin/cart-reminders/summary").allowed
    const [totals, summary] = await Promise.all([
      abandonedCartTotals(knex),
      reminders ? readCartReminderSummary(context.scope) : Promise.resolve(null),
    ])
    return readOutput(
      context,
      {
        window_days: ABANDONED_WINDOW_DAYS,
        carts: totals.reduce((sum, row) => sum + row.carts, 0),
        lines_value_note: "the lines' price times quantity, before discounts and shipping",
        ...(summary === null
          ? {}
          : {
              reminders: {
                window_days: REMINDER_SUMMARY_DAYS,
                ...summary,
                ordered_percent: summary.sent ? percentOf(summary.ordered / summary.sent) : null,
              },
            }),
      },
      [
        datasetOf(
          context.locale,
          {
            name: "abandoned_carts_by_currency",
            about: "Carts left behind in the window, per currency.",
            columns: [
              { key: "currency", tr: "Para birimi", en: "Currency", format: "text" },
              { key: "carts", tr: "Sepet", en: "Carts", format: "number" },
              { key: "signed_in", tr: "Üye sepeti", en: "Signed-in", format: "number" },
              { key: "lines_value", tr: "Sepet değeri", en: "Lines value", format: "number" },
            ],
          },
          totals
        ),
      ]
    )
  },
}
