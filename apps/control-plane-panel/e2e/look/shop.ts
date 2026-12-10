import { NOW, TARGET, dayOf, iso } from "./fleet"
import type { Shop } from "./fleet"

/**
 * A shop's own answers for the look harness (stage two: the shop page,
 * the support desk): its usage and health, its subscription, its support
 * requests and the shop page's summary, shaped as the control plane's.
 * Test tooling only.
 */

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

type Health = Shop["health"]["backend"]

function targetOf(state: Health, probed: boolean) {
  if (!probed || state === null) {
    return { probed, standing: null, history: [], day: { total: 0, ok: 0 } }
  }
  const bad = state === "unhealthy" ? 6 : state === "failing" ? 1 : 0
  const history = Array.from({ length: 24 }, (_, index) => {
    const ok = index >= bad
    return {
      checked_at: iso(-(index * 5 + 1) * MIN),
      ok,
      status_code: ok ? 200 : null,
      latency_ms: ok ? 120 + ((index * 37) % 90) : null,
      error: ok ? null : "health.timeout",
    }
  })
  return {
    probed,
    standing: {
      state,
      consecutive_failures: bad,
      checked_at: iso(-MIN),
      last_ok_at: iso(-(bad * 5 + 1) * MIN),
      unhealthy_since: state === "unhealthy" ? iso(-(3 * 5 + 1) * MIN - 32 * MIN) : null,
      status_code: bad ? null : 200,
      latency_ms: bad ? null : 142,
      error: bad ? "health.timeout" : null,
    },
    history,
    day: { total: 288, ok: 288 - bad * 3 },
  }
}

/** `GET …/tenants/:id/usage-health`. */
export function usageHealthOf(shop: Shop) {
  const setUp = shop.version.reported !== null
  return {
    usage: setUp
      ? {
          reported_at: iso(-40 * MIN),
          received_at: iso(-40 * MIN),
          period: dayOf(0).slice(0, 7),
          counts: {
            products: 412,
            orders_this_month: 186,
            staff: 4,
            storage_mb: 2310,
            llm_credits_this_month: 120,
          },
          last_order_at: iso(-2 * HOUR),
          release: shop.version.reported ?? TARGET,
        }
      : null,
    setup: shop.setup ? { setup: shop.setup, received_at: iso(-40 * MIN) } : null,
    report: { expected: setUp, missing: shop.slug === "golahsap", missing_after_hours: 3 },
    health: {
      unhealthy_after: 3,
      backend: targetOf(shop.health.backend, setUp),
      storefront: targetOf(shop.health.storefront, setUp),
    },
  }
}

/** `GET …/tenants/:id/subscription`. */
export function subscriptionOf(shop: Shop) {
  if (!shop.package || !shop.next_payment_on) {
    return { subscription: null, charges: [], reminders: [], today: dayOf(0), invoicing: "none" }
  }
  const due = shop.next_payment_on
  const charge = (id: string, start: number, status: "open" | "paid", dueOn: string) => ({
    id,
    period: "monthly",
    period_start: dayOf(start),
    period_end: dayOf(start + 30),
    amount: shop.price,
    list_amount: shop.price,
    currency_code: "TRY",
    due_on: dueOn,
    status,
    standing: status === "open" ? (shop.overdue ? "overdue" : "upcoming") : null,
    grace_ends_on: dayOf(shop.overdue ? -2 : 7),
    paid_on: status === "paid" ? dueOn : null,
    method: status === "paid" ? "bank_transfer" : null,
    reference: null,
    settled_by: status === "paid" ? "Selin Aydın" : null,
    settled_at: status === "paid" ? `${dueOn}T09:12:00.000Z` : null,
    settle_reason: null,
    amount_reason: null,
    invoice_number: status === "paid" ? "QTC2026000412" : null,
  })
  return {
    subscription: {
      id: `sub_${shop.slug}`,
      tenant_id: shop.id,
      package: shop.package,
      price: shop.price,
      period: "monthly",
      started_on: dayOf(-120),
      trial_ends_on: null,
      current_period_start: dayOf(-10),
      current_period_end: dayOf(20),
      grace_days: 7,
      grace_days_override: null,
      grace_override_reason: null,
      grace_days_effective: 7,
      status: shop.overdue ? "past_due" : "active",
    },
    charges: [
      charge(`chg_${shop.slug}_3`, -10, "open", due),
      charge(`chg_${shop.slug}_2`, -40, "paid", dayOf(-38)),
      charge(`chg_${shop.slug}_1`, -70, "paid", dayOf(-68)),
    ],
    reminders: [],
    today: dayOf(0),
    invoicing: "none",
  }
}

const OPENERS = ["Emre Şahin", "Zeynep Arslan", "Murat Koç"]
const SUBJECTS: [string, string][] = [
  ["Kargo etiketi yazdırılamıyor", "shipping"],
  ["Havale ile ödeme onayı gelmedi", "payment"],
  ["Ana sayfa görseli bulanık görünüyor", "design"],
  ["Fatura unvanını değiştirmek istiyoruz", "invoice"],
]

/** The busy desk: which shops have requests, and how many are waiting. */
const DESK: Record<string, { open: number; waiting: number; unread: number }> = {
  kuzeybicakcilik: { open: 2, waiting: 1, unread: 1 },
  mavikumas: { open: 1, waiting: 1, unread: 1 },
  mylarte: { open: 1, waiting: 0, unread: 0 },
  egezeytinevi: { open: 1, waiting: 1, unread: 0 },
}

/** `GET /admin/cp/support-requests` rows for the fleet (busy only). */
export function supportRowsOf(fleet: Shop[], busy: boolean) {
  if (!busy) return []
  let number = 1041
  return fleet.flatMap((shop) => {
    const desk = DESK[shop.slug]
    if (!desk) return []
    return Array.from({ length: desk.open }, (_, index) => {
      const [subject, category] = SUBJECTS[(number + index) % SUBJECTS.length] ?? [
        "Kargo etiketi yazdırılamıyor",
        "shipping",
      ]
      const waiting = index < desk.waiting
      number += 1
      return {
        id: `sreq_${shop.slug}_${String(index)}`,
        number,
        tenant: { id: shop.id, name: shop.name, slug: shop.slug },
        subject,
        category,
        state: waiting ? "waiting_staff" : "waiting_shop",
        assignee: waiting ? null : { id: "user_owner", name: "Deniz Kaya" },
        opened_by_name: OPENERS[number % OPENERS.length] ?? "Emre Şahin",
        created_at: iso(-(index + 1) * 26 * HOUR),
        last_message_at: iso(-(index + 1) * 3 * HOUR),
        closed_at: null,
        unread: index < desk.unread,
        message_count: 3 + index,
      }
    })
  })
}

/** `GET /admin/cp/tenants/:id/summary` (new in stage two). */
export function shopSummaryOf(shop: Shop, busy: boolean) {
  const desk = busy ? DESK[shop.slug] : undefined
  const granted = busy && (shop.slug === "kuzeybicakcilik" || shop.slug === "mavikumas")
  return {
    support: {
      open: desk?.open ?? 0,
      waiting: desk?.waiting ?? 0,
      unread: desk?.unread ?? 0,
      oldest_waiting_at: desk?.waiting ? iso(-3 * HOUR) : null,
    },
    support_access: granted
      ? {
          at: iso(-(shop.slug === "mavikumas" ? 12 : 26) * MIN),
          by: "Deniz Kaya",
          minutes: 30,
          expires_at: iso((30 - (shop.slug === "mavikumas" ? 12 : 26)) * MIN),
        }
      : null,
  }
}

/** `GET …/tenants/:id/activity`: a few rows, newest first. */
export function activityOf(shop: Shop) {
  return {
    items: [
      {
        id: "act_3",
        kind: "action",
        at: iso(-26 * MIN),
        actor: "Deniz Kaya",
        action: "POST /admin/cp/tenants/:id/support-grants",
        changes: null,
      },
      {
        id: "act_2",
        kind: "action",
        at: iso(-2 * DAY),
        actor: "Selin Aydın",
        action: "POST /admin/cp/tenants/:id/charges/:charge_id/pay",
        changes: null,
      },
      {
        id: "act_1",
        kind: "status",
        at: shop.status_changed_at,
        actor: "Deniz Kaya",
        from_status: "provisioning",
        to_status: "active",
        reason_code: "provisioned",
        note: null,
      },
    ],
    next_before: null,
  }
}

export { NOW }
