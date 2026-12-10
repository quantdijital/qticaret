import { useTranslation } from "react-i18next"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { useOpenRow } from "@qticaret/admin-ui/hooks/use-open-row"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { ResultLine, useResult } from "@qticaret/admin-ui/patterns/result-line"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { useMe } from "@/features/auth/api"
import { flagName, flagText } from "@/features/packages/format"
import type { EffectiveFlag, TenantDetail } from "@/features/tenants/api"
import { canManageShops } from "@/features/tenants/permissions"
import { guarded } from "@/lib/undo"
import { FeatureOverrideEditor } from "./feature-override-editor"

/**
 * The shop's platform flags (adr/0061 Ek C9), beside its limits: each with
 * the package's value, the shop's own exception (its reason and end
 * beneath) and what its plan document carries. Owner and operator open a
 * row in place (`?flag=`) to give or remove an exception; the result line
 * says what changed with its undo. None in force: the card says so.
 */
export function FlagsCard({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const me = useMe()
  const writable = canManageShops(me?.role) && shop.package !== null
  const [open, setOpen] = useOpenRow("flag")
  const done = useResult()
  const overrideOf = (key: string) => shop.feature_overrides.find((each) => each.key === key)
  const columns: Column<EffectiveFlag>[] = [
    {
      key: "flag",
      header: t("flags.columns.flag"),
      cell: (row) => <span className="font-medium">{flagName(t, row.key)}</span>,
    },
    {
      key: "package",
      header: t("plan.columns.package"),
      className: "hidden sm:table-cell",
      cell: (row) => flagText(t, row.package ?? row.default),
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
            <span>{flagText(t, own.enabled)}</span>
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
      cell: (row) => <span className="font-medium">{flagText(t, row.value)}</span>,
    },
  ]
  return (
    <SectionCard title={t("flags.title")} description={t("flags.shopText")} flush>
      <DataTable
        columns={columns}
        rows={shop.features}
        rowKey={(row) => row.key}
        {...(writable
          ? {
              expansion: {
                open,
                onOpenChange: setOpen,
                rowLabel: (row: EffectiveFlag) => flagName(t, row.key),
                render: (row: EffectiveFlag) => (
                  <FeatureOverrideEditor
                    key={row.key}
                    tenantId={shop.tenant.id}
                    flag={row}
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
        empty={t("flags.none")}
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
