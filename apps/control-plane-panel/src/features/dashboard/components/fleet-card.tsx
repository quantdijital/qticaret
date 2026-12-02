import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { formatCount, formatRelative } from "@qticaret/admin-ui/lib/format"
import { DistributionBar } from "@qticaret/admin-ui/patterns/distribution-bar"
import type { Portion } from "@qticaret/admin-ui/patterns/distribution-bar"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import type { TenantStatus } from "@qticaret/types/control-plane"
import type { Dashboard, FleetOverview } from "@/features/dashboard/api"
import type { ShopView } from "@/features/tenants/api"

/** A link to the shops list narrowed to a view or a status: every figure leads to its shops. */
export function ShopsLink({
  view,
  status,
  children,
  className,
}: {
  view?: ShopView
  status?: TenantStatus
  children: ReactNode
  className?: string
}) {
  return (
    <Link
      to="/tenants"
      search={{ ...(view ? { view } : {}), ...(status ? { status } : {}) }}
      className={className ?? "rounded-sm hover:underline"}
    >
      {children}
    </Link>
  )
}

/** A titled part of a card: a small heading, a figure on its right, the content under. */
export function Part({
  title,
  figure,
  children,
}: {
  title: string
  figure?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
        {figure ? <span className="tabular text-[13px]">{figure}</span> : null}
      </div>
      {children}
    </div>
  )
}

function Versions({ overview }: { overview: FleetOverview }) {
  const { t } = useTranslation()
  const { rows, off_target, no_report } = overview.versions
  const max = Math.max(...rows.map((row) => row.shops), 1)
  if (rows.length === 0) {
    return <p className="text-[13px] text-muted-foreground">{t("overview.fleet.noVersions")}</p>
  }
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <li
            key={row.version}
            className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 text-[13px]"
          >
            <span className="tabular font-medium">{row.version}</span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className={
                    row.target
                      ? "block h-full rounded-full bg-success"
                      : "block h-full rounded-full bg-warning"
                  }
                  style={{ width: `${String((row.shops / max) * 100)}%` }}
                />
              </span>
              {row.target ? (
                <span className="shrink-0 text-xs text-success-text">
                  {t("overview.fleet.target")}
                </span>
              ) : null}
            </span>
            <span className="tabular text-right">{formatCount(row.shops)}</span>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-muted-foreground">
        {off_target > 0 ? (
          <ShopsLink view="off_target" className="font-medium text-warning-text hover:underline">
            {t("overview.fleet.offTarget", { count: off_target })}
          </ShopsLink>
        ) : (
          t("overview.fleet.allOnTarget")
        )}
        {no_report > 0 ? ` · ${t("overview.fleet.noReport", { count: no_report })}` : ""}
      </p>
    </div>
  )
}

/**
 * The fleet at a glance (stage one): shops by status and by health as
 * segmented bars (never a pie), the versions they run against their
 * targets, and the setup checklists and backups in a line each. Every
 * figure that names shops leads to the list narrowed to them.
 */
export function FleetCard({
  dashboard,
  overview,
}: {
  dashboard: Dashboard
  overview: FleetOverview
}) {
  const { t } = useTranslation()
  const { shops } = dashboard
  const status: Portion[] = [
    { key: "active", label: t("tenants.status.active"), value: shops.active, tone: "success" },
    {
      key: "restricted",
      label: t("tenants.status.restricted"),
      value: shops.restricted,
      tone: "warning",
    },
    {
      key: "suspended",
      label: t("tenants.status.suspended"),
      value: shops.suspended,
      tone: "danger",
    },
    {
      key: "provisioning",
      label: t("tenants.status.provisioning"),
      value: shops.provisioning,
      tone: "info",
    },
  ]
  const { health } = overview
  const healthPortions: Portion[] = [
    { key: "healthy", label: t("health.state.healthy"), value: health.healthy, tone: "success" },
    { key: "failing", label: t("health.state.failing"), value: health.failing, tone: "warning" },
    {
      key: "unhealthy",
      label: t("health.state.unhealthy"),
      value: health.unhealthy,
      tone: "danger",
    },
    {
      key: "unknown",
      label: t("overview.fleet.notProbed"),
      value: health.unknown,
      tone: "neutral",
    },
  ]
  const { setup, backups } = overview
  return (
    <SectionCard
      title={t("overview.fleet.title")}
      description={t("overview.fleet.text", { count: overview.live })}
      action={
        <Link to="/tenants" className="text-sm font-medium hover:underline">
          {t("overview.fleet.all")}
        </Link>
      }
    >
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <Part title={t("overview.fleet.status")} figure={formatCount(shops.total)}>
          <DistributionBar
            label={t("overview.fleet.status")}
            portions={status}
            wrap={(portion, children) => (
              <ShopsLink status={portion.key as TenantStatus}>{children}</ShopsLink>
            )}
          />
        </Part>
        <Part title={t("overview.fleet.health")} figure={formatCount(overview.live)}>
          <DistributionBar
            label={t("overview.fleet.health")}
            portions={healthPortions}
            wrap={(portion, children) =>
              portion.key === "failing" || portion.key === "unhealthy" ? (
                <ShopsLink view="unhealthy">{children}</ShopsLink>
              ) : (
                children
              )
            }
          />
        </Part>
        <Part title={t("overview.fleet.versions")}>
          <Versions overview={overview} />
        </Part>
        <Part title={t("overview.fleet.upkeep")}>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-[13px]">
            <dt className="text-muted-foreground">{t("overview.fleet.setupIncomplete")}</dt>
            <dd className="tabular text-right">
              {setup.incomplete > 0 ? (
                <ShopsLink view="setup_incomplete" className="font-medium hover:underline">
                  {formatCount(setup.incomplete)}
                </ShopsLink>
              ) : (
                formatCount(0)
              )}
            </dd>
            <dt className="text-muted-foreground">{t("overview.fleet.backupFailed")}</dt>
            <dd
              className={
                backups.failed > 0
                  ? "tabular text-right font-medium text-destructive-text"
                  : "tabular text-right"
              }
            >
              {formatCount(backups.failed)}
            </dd>
            <dt className="text-muted-foreground">{t("overview.fleet.backupNever")}</dt>
            <dd className="tabular text-right">{formatCount(backups.never)}</dd>
            <dt className="text-muted-foreground">{t("overview.fleet.backupOldest")}</dt>
            <dd className="min-w-0 truncate text-right">
              {backups.oldest ? (
                <Link
                  to="/tenants/$id"
                  params={{ id: backups.oldest.tenant.id }}
                  search={{ part: "version" }}
                  className="hover:underline"
                >
                  {t("overview.fleet.oldestLine", {
                    shop: backups.oldest.tenant.name ?? backups.oldest.tenant.id,
                    age: formatRelative(backups.oldest.at),
                  })}
                </Link>
              ) : (
                "—"
              )}
            </dd>
          </dl>
        </Part>
      </div>
    </SectionCard>
  )
}
