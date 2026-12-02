import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Activity } from "lucide-react"
import { useTranslation } from "react-i18next"
import { formatRelative } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@qticaret/admin-ui/ui/popover"
import { useMe } from "@/features/auth/api"
import { OperationStrip } from "@/features/provisioning/components/operation-strip"
import { operationsQuery } from "@/features/provisioning/operations"
import { codeText, kindName } from "@/features/provisioning/words"
import { canManageShops } from "@/features/tenants/permissions"

/**
 * The top bar's "operations running" indicator (stage one of the
 * redesign): how many runs go across the fleet right now, opening to the
 * list of them (each an OperationStrip) and the latest failures. Only for
 * who reads runs (owner, operator); nothing is drawn for the others.
 */
export function OperationsMenu() {
  const { t } = useTranslation()
  const me = useMe()
  const allowed = canManageShops(me?.role)
  const query = useQuery(operationsQuery(allowed))
  if (!allowed) {
    return null
  }
  const running = query.data?.running ?? []
  const failed = query.data?.failed ?? []
  const count = query.data?.counts.running ?? 0
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className={cn("h-9 gap-2 px-2.5 text-sm", count === 0 && "text-muted-foreground")}
        >
          <span className="relative flex size-4 items-center justify-center">
            <Activity aria-hidden="true" className="size-4" />
            {count > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-info ring-2 ring-card"
              />
            ) : null}
          </span>
          <span className="tabular">{count > 0 ? t("ops.running", { count }) : t("ops.none")}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-3 p-4"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">{t("ops.title")}</h2>
          <Link to="/" className="text-[13px] font-medium hover:underline">
            {t("ops.toOverview")}
          </Link>
        </div>
        {running.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{t("ops.noneText")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {running.map((row) => (
              <li key={row.run_id}>
                <OperationStrip
                  tenantId={row.tenant.id}
                  shop={row.tenant.name ?? row.tenant.id}
                  operation={{
                    kind: row.kind,
                    step: row.step?.name ?? null,
                    started_at: row.started_at,
                    steps: row.steps,
                    silent: row.silent,
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        {failed.length > 0 ? (
          <div className="flex flex-col gap-1.5 border-t pt-3">
            <h3 className="text-xs font-medium text-muted-foreground">
              {t("ops.failedTitle", { count: query.data?.counts.failed_7d ?? failed.length })}
            </h3>
            <ul className="flex flex-col">
              {failed.slice(0, 3).map((row) => (
                <li key={row.run_id} className="flex min-w-0 items-baseline gap-2 py-1 text-[13px]">
                  <Link
                    to="/tenants/$id"
                    params={{ id: row.tenant.id }}
                    search={{ part: "setup" }}
                    className="truncate font-medium hover:underline"
                  >
                    {row.tenant.name ?? row.tenant.id}
                  </Link>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {kindName(t, row.kind)} · {codeText(t, row.error_code)}
                  </span>
                  <span className="tabular shrink-0 text-xs text-muted-foreground">
                    {formatRelative(row.finished_at ?? row.started_at)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
