import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { formatCount, formatDate, formatRelative } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { money } from "@/features/billing/words"
import type { Dashboard } from "@/features/dashboard/api"
import type { SupportSummary } from "@/features/support/api"

/** The card's way to its page, at its foot (a narrow column has no room beside the title). */
function Foot({ to, label }: { to: "/payments" | "/support"; label: string }) {
  return (
    <Link to={to} className="mt-auto self-start pt-4 text-sm font-medium hover:underline">
      {label}
    </Link>
  )
}

/** One fact: its words on the left, its figure on the right, and a quieter line under. */
function Fact({
  label,
  value,
  line,
  tone,
}: {
  label: ReactNode
  value: ReactNode
  line?: ReactNode
  tone?: "danger" | "warning" | undefined
}) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{label}</span>
        <span
          className={cn(
            "tabular shrink-0 font-semibold",
            tone === "danger" && "text-destructive-text",
            tone === "warning" && "text-warning-text"
          )}
        >
          {value}
        </span>
      </div>
      {line ? <span className="text-[13px] leading-5 text-muted-foreground">{line}</span> : null}
    </div>
  )
}

/**
 * Money at a glance (stage one): monthly recurring revenue with its
 * paying and trial subscriptions, what is overdue (its oldest), and what
 * renews in the next days; each a link to the payments screen's list.
 */
export function MoneyCard({ dashboard }: { dashboard: Dashboard }) {
  const { t } = useTranslation()
  const { revenue, overdue, renewals } = dashboard
  const oldest = overdue.oldest[0]
  const next = renewals.next[0]
  return (
    <SectionCard title={t("overview.money.title")}>
      <div className="flex flex-col divide-y">
        <Fact
          label={t("overview.money.mrr")}
          value={money(revenue.mrr, revenue.currency_code)}
          line={t("overview.money.mrrLine", {
            count: revenue.paying_count,
            trial: formatCount(revenue.trial.count),
          })}
        />
        <Fact
          label={
            <Link to="/payments" search={{ view: "overdue" }} className="hover:underline">
              {t("overview.money.overdue", { count: overdue.count })}
            </Link>
          }
          value={money(overdue.total)}
          tone={overdue.count > 0 ? "danger" : undefined}
          line={
            oldest
              ? t("overview.money.overdueOldest", {
                  shop: oldest.tenant.name ?? oldest.tenant.id,
                  date: formatDate(oldest.due_on),
                })
              : t("overview.money.noOverdue")
          }
        />
        <Fact
          label={
            <Link to="/payments" search={{ view: "upcoming" }} className="hover:underline">
              {t("overview.money.renewals", { days: renewals.days, count: renewals.count })}
            </Link>
          }
          value={money(renewals.total)}
          line={
            next
              ? t("overview.money.renewalsNext", {
                  shop: next.tenant.name ?? next.tenant.id,
                  date: formatDate(next.due_on),
                })
              : t("overview.money.noRenewals", { days: renewals.days })
          }
        />
      </div>
      <Foot to="/payments" label={t("overview.money.all")} />
    </SectionCard>
  )
}

/**
 * The support desk in counts (stage one): open requests, those waiting
 * for staff, unread ones, and since when the longest wait has run.
 */
export function SupportCard({ summary }: { summary: SupportSummary | undefined }) {
  const { t } = useTranslation()
  const waiting = summary?.waiting ?? 0
  return (
    <SectionCard title={t("overview.support.title")}>
      <div className="flex flex-col divide-y">
        <Fact
          label={
            <Link to="/support" search={{ state: "waiting_staff" }} className="hover:underline">
              {t("overview.support.waiting")}
            </Link>
          }
          value={formatCount(waiting)}
          tone={waiting > 0 ? "warning" : undefined}
          line={
            summary?.oldest_waiting_at
              ? t("overview.support.oldest", { since: formatRelative(summary.oldest_waiting_at) })
              : t("overview.support.noneWaiting")
          }
        />
        <Fact label={t("overview.support.unread")} value={formatCount(summary?.unread ?? 0)} />
        {summary?.open !== undefined ? (
          <Fact label={t("overview.support.open")} value={formatCount(summary.open)} />
        ) : null}
      </div>
      <Foot to="/support" label={t("overview.support.all")} />
    </SectionCard>
  )
}
