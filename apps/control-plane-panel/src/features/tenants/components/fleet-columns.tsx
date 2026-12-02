import { Link } from "@tanstack/react-router"
import type { TFunction } from "i18next"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import type { TenantRow } from "@/features/tenants/api"
import { BackupCell, Dash, HealthBadge, OperationLine, SetupCell } from "./fleet-cells"
import { ShopNo } from "./shop-no"
import { TenantStatusBadge } from "./tenant-status"

/**
 * The fleet table's columns (stage one): the shop, its status (and the
 * run under way), health, version against its target, last backup's
 * age, setup checklist, and plan with its next payment in one cell. Narrow screens drop the
 * columns from the right; the shop's cell then carries status and health.
 */
export function fleetColumns(t: TFunction): Column<TenantRow>[] {
  return [
    {
      key: "shop",
      header: t("tenants.columns.shop"),
      fill: true,
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          {/* The row opens the shop; the keyboard reaches it through this link */}
          <Link
            to="/tenants/$id"
            params={{ id: row.id }}
            className="truncate font-medium hover:underline"
            onClick={(event) => {
              event.stopPropagation()
            }}
          >
            {row.name}
          </Link>
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">{row.primary_hostname ?? row.slug}</span>
            <ShopNo shopNo={row.shop_no} className="shrink-0 gap-1 [&>span:first-child]:sr-only" />
          </span>
          {/* Narrow: status and health under the name, the columns being gone */}
          <span className="mt-1 flex flex-wrap items-center gap-1.5 sm:hidden">
            <TenantStatusBadge status={row.status} />
            <HealthBadge row={row} t={t} />
          </span>
          <span className="sm:hidden">
            <OperationLine row={row} t={t} />
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: t("tenants.columns.status"),
      className: "hidden sm:table-cell",
      cell: (row) => (
        <div className="flex min-w-0 flex-col items-start gap-1">
          <TenantStatusBadge status={row.status} />
          <OperationLine row={row} t={t} />
        </div>
      ),
    },
    {
      key: "health",
      header: t("tenants.columns.health"),
      className: "hidden sm:table-cell",
      cell: (row) => <HealthBadge row={row} t={t} />,
    },
    {
      key: "version",
      header: t("tenants.columns.version"),
      className: "hidden lg:table-cell",
      cell: (row) =>
        row.version.reported ? (
          <span className="flex flex-col">
            <span className="tabular text-sm">{row.version.reported.version}</span>
            {row.version.drift && row.version.target ? (
              <span className="tabular text-xs text-warning-text">
                {t("tenants.fleet.toTarget", { version: row.version.target.version })}
              </span>
            ) : null}
          </span>
        ) : (
          <Dash />
        ),
    },
    {
      key: "backup",
      header: t("tenants.columns.backup"),
      className: "hidden xl:table-cell",
      cell: (row) => <BackupCell row={row} t={t} />,
    },
    {
      key: "setup",
      header: t("tenants.columns.setup"),
      className: "hidden lg:table-cell",
      cell: (row) => <SetupCell row={row} t={t} />,
    },
    {
      // The plan and when it is paid next, in one cell: the table stays within a desk's width
      key: "plan",
      header: t("tenants.columns.planPayment"),
      className: "hidden md:table-cell",
      cell: (row) => (
        <span className="flex flex-col">
          {row.package ? (
            <span className="text-sm">{row.package.name}</span>
          ) : (
            <span className="text-xs text-muted-foreground">{t("tenants.noPackage")}</span>
          )}
          {row.next_payment_on ? (
            <span
              className={cn(
                "tabular text-xs",
                row.overdue ? "font-medium text-destructive-text" : "text-muted-foreground"
              )}
            >
              {row.overdue
                ? t("tenants.fleet.overdueSince", { date: formatDate(row.next_payment_on) })
                : t("tenants.fleet.nextOn", { date: formatDate(row.next_payment_on) })}
            </span>
          ) : null}
        </span>
      ),
    },
  ]
}
