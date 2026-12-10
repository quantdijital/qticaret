import { useTranslation } from "react-i18next"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { useOpenRow } from "@qticaret/admin-ui/hooks/use-open-row"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { ResultLine, useResult } from "@qticaret/admin-ui/patterns/result-line"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { useMe } from "@/features/auth/api"
import { limitText, priceText } from "@/features/packages/format"
import type { EffectiveLimit, TenantDetail } from "@/features/tenants/api"
import { canManageShops } from "@/features/tenants/permissions"
import { guarded } from "@/lib/undo"
import { OverrideEditor } from "./override-editor"

/**
 * The shop's limits (adr/0061 §2): each registry limit with the plan's
 * value, the shop's own exception (its reason and end beneath) and what
 * applies. Owner and operator open a limit's row in place (`?limit=`) to
 * give, change or remove an exception; the result line under the card
 * says what changed with its undo. The plan itself is changed in the
 * Abonelik card beside it.
 */
export function PlanCard({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const me = useMe()
  const writable = canManageShops(me?.role)
  const [open, setOpen] = useOpenRow("limit")
  const done = useResult()
  const overrideOf = (key: string) => shop.overrides.find((each) => each.key === key)
  const columns: Column<EffectiveLimit>[] = [
    {
      key: "limit",
      header: t("plan.columns.limit"),
      cell: (row) => (
        <div className="flex flex-col">
          <span className="font-medium">{t(`limits.keys.${row.key}`)}</span>
          {row.key === "orders_per_month" ? (
            <span className="text-xs text-muted-foreground">{t("limits.warnOnly")}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "package",
      header: t("plan.columns.package"),
      align: "right",
      className: "hidden sm:table-cell",
      cell: (row) => <span className="tabular-nums">{limitText(t, row.key, row.package)}</span>,
    },
    {
      key: "override",
      header: t("plan.columns.override"),
      cell: (row) => {
        const own = overrideOf(row.key)
        if (!own) {
          return <span className="text-muted-foreground">—</span>
        }
        return (
          <div className="flex min-w-0 flex-col">
            <span className="tabular-nums">{limitText(t, row.key, own.value)}</span>
            <span className="truncate text-xs text-muted-foreground">
              {own.expires_at
                ? t("plan.until", { reason: own.reason, date: formatDate(own.expires_at) })
                : own.reason}
            </span>
          </div>
        )
      },
    },
    {
      key: "applies",
      header: t("plan.columns.applies"),
      align: "right",
      cell: (row) => (
        <span className="font-medium tabular-nums">{limitText(t, row.key, row.value)}</span>
      ),
    },
  ]
  return (
    <SectionCard
      title={t("plan.title")}
      description={
        shop.package
          ? t("plan.on", { name: shop.package.name, price: priceText(t, shop.package) })
          : t("plan.noPackage")
      }
      flush
    >
      <DataTable
        columns={columns}
        rows={shop.limits}
        rowKey={(row) => row.key}
        {...(writable
          ? {
              expansion: {
                open,
                onOpenChange: setOpen,
                rowLabel: (row: EffectiveLimit) => t(`limits.keys.${row.key}`),
                render: (row: EffectiveLimit) => (
                  <OverrideEditor
                    // A fresh draft for each row opened
                    key={row.key}
                    tenantId={shop.tenant.id}
                    limit={row}
                    override={overrideOf(row.key) ?? null}
                    onClose={() => {
                      setOpen(null)
                    }}
                    onDone={(result) => {
                      done.show(guarded(t, result))
                    }}
                  />
                ),
              },
            }
          : {})}
        empty={t("plan.noPackage")}
      />
      <ResultLine
        className="px-5 pb-4"
        result={done.result}
        undoing={done.undoing}
        onUndo={done.undo}
        onClear={done.clear}
      />
    </SectionCard>
  )
}
