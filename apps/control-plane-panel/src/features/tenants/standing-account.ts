import type { TFunction } from "i18next"
import { formatDate, formatRelative } from "@qticaret/admin-ui/lib/format"
import type { SubscriptionDetail } from "@/features/billing/api"
import { money } from "@/features/billing/words"
import { priceText } from "@/features/packages/format"
import type { TenantDetail } from "./api"
import { row, waiting } from "./standing-row"
import type { StandingRow } from "./standing-row"
import type { ShopSummary } from "./summary"

/** The status panel's right card ("Hesap"): what the shop pays, its support, who went into its panel. */

function paymentRow(t: TFunction, billing: SubscriptionDetail | undefined): StandingRow {
  const label = t("standing.payment.label")
  if (!billing) {
    return waiting(t, "payment", label, "plan")
  }
  const sub = billing.subscription
  if (!sub) {
    return row("payment", label, "plan", "neutral", t("standing.payment.none"))
  }
  const open = billing.charges
    .filter((charge) => charge.status === "open")
    .sort((a, b) => a.due_on.localeCompare(b.due_on))
  const late = open.filter(
    (charge) => charge.standing === "overdue" || charge.standing === "past_due"
  )
  if (late.length > 0) {
    const owed = late.reduce((sum, charge) => sum + charge.amount, 0)
    return row(
      "payment",
      label,
      "plan",
      late.some((charge) => charge.standing === "overdue") ? "danger" : "warning",
      t("standing.payment.late", { amount: money(owed, late[0]?.currency_code) }),
      t("standing.payment.lateSince", {
        date: formatDate(late[0]?.due_on ?? billing.today),
        count: late.length,
      })
    )
  }
  if (sub.status === "trialing" && sub.trial_ends_on) {
    return row(
      "payment",
      label,
      "plan",
      "info",
      t("standing.payment.trial"),
      t("standing.payment.trialEnds", { date: formatDate(sub.trial_ends_on) })
    )
  }
  const next = open[0]
  return next
    ? row(
        "payment",
        label,
        "plan",
        "success",
        t("standing.payment.next", { date: formatDate(next.due_on) }),
        money(next.amount, next.currency_code)
      )
    : row("payment", label, "plan", "success", t("standing.payment.settled"))
}

function supportRow(t: TFunction, summary: ShopSummary | undefined): StandingRow {
  const label = t("standing.support.label")
  if (!summary) {
    return waiting(t, "support", label, "support")
  }
  const { open, waiting: owed, oldest_waiting_at } = summary.support
  if (open === 0) {
    return row("support", label, "support", "neutral", t("standing.support.none"))
  }
  if (owed > 0) {
    return row(
      "support",
      label,
      "support",
      "warning",
      t("standing.support.waiting", { count: owed }),
      [
        t("standing.support.open", { count: open }),
        oldest_waiting_at
          ? t("standing.support.oldest", { when: formatRelative(oldest_waiting_at) })
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    )
  }
  return row(
    "support",
    label,
    "support",
    "neutral",
    t("standing.support.open", { count: open }),
    t("standing.support.answered")
  )
}

function accessRow(t: TFunction, summary: ShopSummary | undefined, now: Date): StandingRow {
  const label = t("standing.access.label")
  if (!summary) {
    return waiting(t, "access", label, "notes")
  }
  const access = summary.support_access
  if (!access) {
    return row("access", label, "notes", "neutral", t("standing.access.never"))
  }
  const who = [access.by, formatRelative(access.at, now)].filter(Boolean).join(" · ")
  const until = access.expires_at ? new Date(access.expires_at).getTime() : 0
  if (until > now.getTime()) {
    const minutes = Math.max(1, Math.ceil((until - now.getTime()) / 60_000))
    return row("access", label, "notes", "info", t("standing.access.open", { count: minutes }), who)
  }
  return row("access", label, "notes", "neutral", t("standing.access.closed"), who)
}

/** The right card ("Hesap"): what the shop pays, who it talks to, who went into its panel. */
export function accountRows(
  t: TFunction,
  input: {
    shop: TenantDetail
    billing: SubscriptionDetail | undefined
    summary: ShopSummary | undefined
    now: Date
  }
): StandingRow[] {
  const { shop, billing, summary, now } = input
  const plan = shop.package
    ? {
        ...row("plan", t("standing.plan.label"), "plan", "neutral", shop.package.name),
        detail: priceText(t, shop.package),
        fact: true,
      }
    : // A closed shop pays nothing: no plan is no concern there
      row(
        "plan",
        t("standing.plan.label"),
        "plan",
        shop.tenant.status === "closed" ? "neutral" : "warning",
        t("tenants.noPackage")
      )
  return [plan, paymentRow(t, billing), supportRow(t, summary), accessRow(t, summary, now)]
}
