import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { LOOKBACK_MS, dueWindow, winbackWindow } from "../../../lib/marketing-automations/rules"
import { DAY_MS } from "../../../lib/marketing-automations/rules"
import type { AutomationKind } from "../../../modules/marketing-automations/models/automation-send"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../modules/marketing-automations"
import type MarketingAutomationsModuleService from "../../../modules/marketing-automations/service"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import type { AutomationSettings } from "../../../modules/platform-settings/sections"
import { priceDropCandidates } from "./price-drop"

type Container = Pick<MedusaContainer, "resolve">

/** One reason to send, before it is claimed: the address is only to key the recipient. */
export interface Candidate {
  automation: AutomationKind
  subject_key: string
  period_key: string
  source_id: string
  customer_id: string | null
  email: string
  facts: Record<string, unknown> | null
}

/** Rows read at a time for one automation's run, however few qualify. */
export const SCAN = 500

const automationsOf = (container: Container) =>
  container.resolve<MarketingAutomationsModuleService>(MARKETING_AUTOMATIONS_MODULE)

/** The candidates whose key has not been claimed yet. */
async function unclaimed(container: Container, candidates: Candidate[]): Promise<Candidate[]> {
  const first = candidates[0]
  if (!first) {
    return []
  }
  const claimed = await automationsOf(container).claimedKeys(
    first.automation,
    candidates.map((each) => each.subject_key)
  )
  return candidates.filter((each) => !claimed.has(`${each.subject_key}|${each.period_key}`))
}

/** Customers' addresses by id (`listCustomers`). */
async function emailsOf(container: Container, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map()
  }
  const rows = await container
    .resolve(Modules.CUSTOMER)
    .listCustomers({ id: [...new Set(ids)] }, { select: ["id", "email"], take: null })
  return new Map(rows.flatMap((row) => (row.email ? [[row.id, row.email] as const] : [])))
}

/**
 * Welcome: an e-mail consent granted from the newsletter box or the
 * account form `welcome_delay_hours` ago (within the lookback), once per
 * address ever. Checkout's consent is left out: that shopper just bought.
 */
async function welcomeCandidates(
  container: Container,
  settings: AutomationSettings,
  now: Date
): Promise<Candidate[]> {
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  const window = dueWindow(now, settings.welcome_delay_hours * 60 * 60 * 1000, LOOKBACK_MS.welcome)
  const rows = await messaging.listMessageConsents(
    {
      channel: "email",
      status: "granted",
      source: ["newsletter", "account"],
      changed_at: { $gte: window.from, $lt: window.until },
    },
    {
      select: ["id", "customer_id", "recipient_hash", "recipient_encrypted"],
      order: { changed_at: "ASC" },
      take: SCAN,
    }
  )
  const emails = await emailsOf(
    container,
    rows.flatMap((row) => row.customer_id ?? [])
  )
  const candidates = rows.flatMap((row): Candidate[] => {
    const email =
      (row.customer_id ? emails.get(row.customer_id) : null) ?? messaging.iysAddressOf(row)
    return email
      ? [
          {
            automation: "welcome",
            subject_key: row.recipient_hash,
            period_key: "once",
            source_id: row.id,
            customer_id: row.customer_id ?? null,
            email,
            facts: { promotion_id: settings.welcome_promotion_id },
          },
        ]
      : []
  })
  return unclaimed(container, candidates)
}

interface DeliveredRow {
  order?: { id: string; email: string | null; customer_id: string | null; status?: string } | null
}

/** Review request: an order delivered `review_request_days` ago, once per order. */
async function reviewCandidates(
  container: Container,
  settings: AutomationSettings,
  now: Date
): Promise<Candidate[]> {
  const window = dueWindow(now, settings.review_request_days * DAY_MS, LOOKBACK_MS.review_request)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "fulfillment",
    fields: ["id", "order.id", "order.email", "order.customer_id", "order.status"],
    filters: { delivered_at: { $gte: window.from, $lt: window.until } },
    pagination: { take: SCAN, order: { delivered_at: "ASC" } },
  })
  const seen = new Set<string>()
  const candidates = (data as DeliveredRow[]).flatMap((row): Candidate[] => {
    const order = row.order
    if (!order?.email || order.status === "canceled" || seen.has(order.id)) {
      return []
    }
    seen.add(order.id)
    return [
      {
        automation: "review_request",
        subject_key: order.id,
        period_key: "once",
        source_id: order.id,
        customer_id: order.customer_id,
        email: order.email,
        facts: null,
      },
    ]
  })
  return unclaimed(container, candidates)
}

/**
 * Win-back: a member whose last order (not cancelled, not a draft) is
 * older than `winback_days` but within half a year more; once per last
 * order, so a customer who orders again and lapses again is asked again.
 * Read in SQL with the keys already claimed left out, so customers once
 * asked do not crowd out the rest.
 */
async function winbackCandidates(
  container: Container,
  settings: AutomationSettings,
  now: Date
): Promise<Candidate[]> {
  const window = winbackWindow(now, settings.winback_days)
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  const result = await knex.raw<{ rows: { customer_id: string; id: string }[] }>(
    `SELECT last.customer_id, last.id
       FROM (SELECT DISTINCT ON (o.customer_id) o.customer_id, o.id, o.created_at
               FROM "order" o
              WHERE o.deleted_at IS NULL AND o.customer_id IS NOT NULL
                AND o.status <> 'canceled' AND o.is_draft_order = false
              ORDER BY o.customer_id, o.created_at DESC) last
      WHERE last.created_at >= ? AND last.created_at < ?
        AND NOT EXISTS (
              SELECT 1 FROM automation_send s
               WHERE s.deleted_at IS NULL AND s.automation = 'winback'
                 AND s.subject_key = last.customer_id AND s.period_key = last.id)
      ORDER BY last.created_at ASC
      LIMIT ?`,
    [window.from, window.until, SCAN]
  )
  const emails = await emailsOf(
    container,
    result.rows.map((row) => row.customer_id)
  )
  return result.rows.flatMap((row): Candidate[] => {
    const email = emails.get(row.customer_id)
    return email
      ? [
          {
            automation: "winback",
            subject_key: row.customer_id,
            period_key: row.id,
            source_id: row.customer_id,
            customer_id: row.customer_id,
            email,
            facts: { promotion_id: settings.winback_promotion_id, last_order_id: row.id },
          },
        ]
      : []
  })
}

/** The automation's reasons to send now, not claimed yet, oldest first. */
export async function candidatesOf(
  container: Container,
  automation: AutomationKind,
  settings: AutomationSettings,
  now: Date
): Promise<Candidate[]> {
  switch (automation) {
    case "welcome":
      return welcomeCandidates(container, settings, now)
    case "review_request":
      return reviewCandidates(container, settings, now)
    case "winback":
      return winbackCandidates(container, settings, now)
    case "price_drop":
      return unclaimed(container, await priceDropCandidates(container, settings, now))
  }
}
