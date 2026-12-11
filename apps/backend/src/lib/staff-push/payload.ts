import type { MessageLocale } from "../errors/messages"
import { NOTIFICATION_LOCALE } from "../notifications/messages"
import {
  PUSH_DEFAULT_BODY,
  PUSH_GROUP_TITLES,
  PUSH_MESSAGES,
  PUSH_PARAMS,
  PUSH_TEST_TEXT,
} from "../notifications/push-messages"
import { isCleanText } from "../security/text"
import { groupOf } from "./recipients"

/**
 * A push's content (adr/0094 §5): title, a short line, the panel page it
 * opens and a tag (a newer push on the same record replaces the older one
 * on the device). Never a customer's personal data: the main kinds are
 * worded here from numbers only; others use the bell's own title only
 * where their writers keep people out of it (`STORED_TITLE_KINDS`), else
 * their group's line.
 */
export interface PushPayload {
  title: string
  body: string
  url: string
  tag: string
}

/** A bell row, as much of it as a push reads. */
export interface FeedRow {
  id: string
  trigger_type: string | null
  resource_id?: string | null
  data?: Record<string, unknown> | null
}

const TITLE_MAX = 120
const BODY_MAX = 200
const PARAM_MAX = 40

/**
 * The kinds whose bell title names records, counts and the shop's own
 * things only (a number, a total, a product, a provider, a campaign): it
 * may go to a lock screen. Not `contact_message.` (the sender's name) nor
 * `support_access.` (the platform operator's name); a kind of no prefix
 * here falls to its group's line. A new writer here keeps people out of
 * its title (lib/notifications/messages.ts).
 */
const STORED_TITLE_KINDS = [
  "orders.",
  "wholesale.",
  "returns.",
  "payments.",
  "payment_links.",
  "stock.",
  "einvoice.",
  "accounting.",
  "booking.",
  "messaging.",
  "campaigns.",
  "marketplaces.",
  "ai.",
  "webhooks.",
  "integration_credentials.",
  "exchange_rates.",
  "migration.",
  "support.",
]

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

// A record id in a server text ("order_01…") is no one's business on a lock screen
const withoutRecordIds = (text: string): string => text.replace(/\b[a-z]+_[0-9A-Z]{20,}\b/g, "—")

const paramsOf = (data: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(
    PUSH_PARAMS.flatMap((name) => {
      const value = data[name]
      const text =
        typeof value === "number" ? String(value) : typeof value === "string" ? value : ""
      return text && text.length <= PARAM_MAX && isCleanText(text) ? [[name, text]] : []
    })
  )

const fill = (text: string, params: Record<string, string>): string =>
  text.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => params[name] ?? whole)

// A record's id as Medusa makes them, before it goes into a path
const RECORD_ID = /^[a-z]+_[0-9A-Za-z]{10,40}$/
const idOf = (value: unknown): string | null =>
  typeof value === "string" && RECORD_ID.test(value) ? value : null

/** The panel page an alert opens; the alerts page when it names no record the panel opens. */
export function pushUrlOf(data: Record<string, unknown>): string {
  const kind = data["kind"]
  if (kind === "wholesale_order") {
    return "/wholesale/orders"
  }
  if (kind === "fraud_review") {
    return "/orders/review"
  }
  if (kind === "contact_message") {
    return "/customers/contact-messages"
  }
  if (kind === "return_requested") {
    return "/orders/returns"
  }
  if (kind === "low_stock") {
    const product = idOf(data["product_id"])
    return product ? `/products/${product}` : "/inventory?view=low"
  }
  const order = idOf(data["order_id"])
  return order ? `/orders/${order}` : "/notifications"
}

function textOf(row: FeedRow, locale: MessageLocale): { title: string; body: string } {
  const data = row.data ?? {}
  const trigger = row.trigger_type ?? ""
  const group = groupOf(row.trigger_type)
  const fallback = { title: PUSH_GROUP_TITLES[locale][group], body: PUSH_DEFAULT_BODY[locale] }
  const own = Object.hasOwn(PUSH_MESSAGES[locale], trigger)
    ? PUSH_MESSAGES[locale][trigger]
    : undefined
  if (own) {
    const params = paramsOf(data)
    const title = fill(own.title, params)
    // A value missing (no total kept): the group's line, never a half-filled one
    return title.includes("{{") ? fallback : { title, body: own.body }
  }
  const stored = data["title"]
  if (
    STORED_TITLE_KINDS.some((prefix) => trigger.startsWith(prefix)) &&
    typeof stored === "string" &&
    stored.trim() !== "" &&
    isCleanText(stored)
  ) {
    return { title: withoutRecordIds(stored.trim()), body: fallback.body }
  }
  return fallback
}

/** The push a bell row sends. */
export function pushPayloadOf(
  row: FeedRow,
  locale: MessageLocale = NOTIFICATION_LOCALE
): PushPayload {
  const { title, body } = textOf(row, locale)
  return {
    title: clip(title, TITLE_MAX),
    body: clip(body, BODY_MAX),
    url: pushUrlOf(row.data ?? {}),
    tag: clip(`${row.trigger_type ?? "alert"}:${row.resource_id ?? row.id}`, 64),
  }
}

/** The test push from a member's own settings. */
export function testPushPayload(locale: MessageLocale = NOTIFICATION_LOCALE): PushPayload {
  return { ...PUSH_TEST_TEXT[locale], url: "/notifications", tag: "staff-push-test" }
}
