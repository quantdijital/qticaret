import { Link } from "@tanstack/react-router"
import { CircleCheck } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { formatCount, formatDate, formatRelative } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { money } from "@/features/billing/words"
import type { Dashboard, FleetOverview } from "@/features/dashboard/api"
import type { Operations } from "@/features/provisioning/operations"
import { codeText, kindName, stepName } from "@/features/provisioning/words"
import type { ShopView } from "@/features/tenants/api"
import { ShopsLink } from "./fleet-card"

interface Row {
  key: string
  id: string
  name: string
  line: string
  part: string
}

interface Reason {
  key: string
  tone: StatusTone
  count: number
  view?: ShopView
  rows: Row[]
}

const DOT: Record<StatusTone, string> = {
  danger: "bg-destructive",
  warning: "bg-warning",
  info: "bg-info",
  success: "bg-success",
  neutral: "bg-muted-foreground/50",
}

/** The reasons to look, worst first; a reason with nothing in it is left out. */
function reasonsOf(
  t: ReturnType<typeof useTranslation>["t"],
  dashboard: Dashboard,
  overview: FleetOverview,
  operations: Operations | undefined
): Reason[] {
  const shops = dashboard.health.shops
  const named = (shop: { id: string; name: string | null }) => shop.name ?? shop.id
  const reasons: Reason[] = [
    {
      key: "unhealthy",
      tone: "danger",
      count: overview.views.unhealthy,
      view: "unhealthy",
      rows: shops
        .filter((row) => row.problem === "unhealthy")
        .map((row) => ({
          key: `u-${row.tenant.id}`,
          id: row.tenant.id,
          name: named(row.tenant),
          line: t("overview.attention.unhealthyLine", {
            target: t(`health.targets.${row.target ?? "backend"}`),
            since: formatRelative(row.since),
          }),
          part: "usage",
        })),
    },
    {
      key: "failedRuns",
      tone: "danger",
      count: operations?.counts.failed_7d ?? 0,
      rows: (operations?.failed ?? []).map((row) => ({
        key: `f-${row.run_id}`,
        id: row.tenant.id,
        name: named(row.tenant),
        line: [
          kindName(t, row.kind),
          row.step && stepName(t, row.step.name) !== kindName(t, row.kind)
            ? stepName(t, row.step.name)
            : null,
          formatRelative(row.finished_at ?? row.started_at),
          codeText(t, row.error_code),
        ]
          .filter(Boolean)
          .join(" · "),
        part: "setup",
      })),
    },
    {
      key: "stale",
      tone: "warning",
      count: dashboard.health.stale,
      rows: shops
        .filter((row) => row.problem === "stale")
        .map((row) => ({
          key: `s-${row.tenant.id}`,
          id: row.tenant.id,
          name: named(row.tenant),
          line: t("overview.attention.staleLine", { since: formatRelative(row.since) }),
          part: "usage",
        })),
    },
    {
      key: "overdue",
      tone: "warning",
      count: overview.views.overdue,
      view: "overdue",
      rows: dashboard.overdue.oldest.map((row) => ({
        key: `o-${row.tenant.id}-${row.due_on}`,
        id: row.tenant.id,
        name: named(row.tenant),
        line: t("overview.attention.overdueLine", {
          amount: money(row.amount),
          date: formatDate(row.due_on),
        }),
        part: "subscription",
      })),
    },
    { key: "backupFailed", tone: "warning", count: overview.backups.failed, rows: [] },
    {
      key: "offTarget",
      tone: "neutral",
      count: overview.views.off_target,
      view: "off_target",
      rows: [],
    },
    {
      key: "setupIncomplete",
      tone: "neutral",
      count: overview.views.setup_incomplete,
      view: "setup_incomplete",
      rows: [],
    },
  ]
  return reasons.filter((reason) => reason.count > 0)
}

function ReasonGroup({ reason }: { reason: Reason }) {
  const { t } = useTranslation()
  const more = reason.count - Math.min(reason.rows.length, 3)
  return (
    <li className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", DOT[reason.tone])} />
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">
          {t(`overview.attention.reasons.${reason.key}`)}
        </h3>
        <span className="tabular text-sm font-semibold">{formatCount(reason.count)}</span>
        {reason.view ? (
          <ShopsLink
            view={reason.view}
            className="shrink-0 text-[13px] font-medium hover:underline"
          >
            {t("overview.attention.seeList")}
          </ShopsLink>
        ) : null}
      </div>
      {reason.rows.length > 0 ? (
        <ul className="ml-[1.125rem] flex flex-col">
          {reason.rows.slice(0, 3).map((row) => (
            <li key={row.key} className="flex min-w-0 items-baseline gap-2 py-0.5 text-[13px]">
              <Link
                to="/tenants/$id"
                params={{ id: row.id }}
                search={{ part: row.part }}
                className="shrink-0 font-medium hover:underline"
              >
                {row.name}
              </Link>
              <span className="min-w-0 truncate text-muted-foreground">{row.line}</span>
            </li>
          ))}
          {more > 0 && reason.rows.length > 0 ? (
            <li className="py-0.5 text-xs text-muted-foreground">
              {t("overview.attention.more", { count: more })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  )
}

/** Everything is fine: said calmly, with what was looked at and when. */
function AllClear({ checkedAt }: { checkedAt: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-1 items-start gap-3 rounded-md bg-muted/60 px-4 py-4">
      <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">{t("overview.attention.clear")}</p>
        <p className="text-[13px] leading-5 text-muted-foreground">
          {t("overview.attention.clearText")} {checkedAt}
        </p>
      </div>
    </div>
  )
}

/**
 * The shops that need someone (stage one): grouped by reason, worst
 * first (unhealthy, failed runs, silent, overdue, failed backups, off
 * target, setup open), each with its count, a link to the list narrowed
 * to it, and its first shops with the reason in words.
 */
export function AttentionCard({
  dashboard,
  overview,
  operations,
  checkedAt,
}: {
  dashboard: Dashboard
  overview: FleetOverview
  operations: Operations | undefined
  checkedAt: ReactNode
}) {
  const { t } = useTranslation()
  const reasons = reasonsOf(t, dashboard, overview, operations)
  return (
    <SectionCard
      title={t("overview.attention.title")}
      description={
        reasons.length > 0
          ? t("overview.attention.text", { count: reasons.length })
          : t("overview.attention.textClear")
      }
    >
      {reasons.length === 0 ? (
        <AllClear checkedAt={checkedAt} />
      ) : (
        <ul className="flex flex-col divide-y">
          {reasons.map((reason) => (
            <ReasonGroup key={reason.key} reason={reason} />
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
