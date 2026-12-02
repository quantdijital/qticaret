import type { TFunction } from "i18next"
import { formatDateTime, formatRelative } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { HEALTH_TONES, worstOf } from "@/features/monitoring/rules"
import { setupProgress } from "@/features/monitoring/setup-rules"
import { kindName, stepName } from "@/features/provisioning/words"
import type { TenantRow } from "@/features/tenants/api"

/** The fleet table's cells (fleet-columns.tsx), one shop's facts each. */

export function Dash() {
  return <span className="text-muted-foreground">—</span>
}

export function HealthBadge({ row, t }: { row: TenantRow; t: TFunction }) {
  const state = worstOf([row.health.backend, row.health.storefront])
  return state ? (
    <StatusBadge tone={HEALTH_TONES[state]}>{t(`health.state.${state}`)}</StatusBadge>
  ) : (
    <span className="text-xs text-muted-foreground">{t("tenants.fleet.notProbed")}</span>
  )
}

/** The run under way in a few words, under the status. */
export function OperationLine({ row, t }: { row: TenantRow; t: TFunction }) {
  if (!row.operation) {
    return null
  }
  return (
    <span
      className="flex max-w-52 min-w-0 items-center gap-1.5 text-xs text-info-text"
      title={[
        kindName(t, row.operation.kind),
        row.operation.step ? stepName(t, row.operation.step) : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-info" />
      <span className="truncate">
        {[
          kindName(t, row.operation.kind),
          row.operation.step ? stepName(t, row.operation.step) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </span>
  )
}

/** Setup checklist done of all, as a short bar and its count; what is missing in its title. */
export function SetupCell({ row, t }: { row: TenantRow; t: TFunction }) {
  const progress = setupProgress(row.setup)
  if (!progress) {
    return <Dash />
  }
  const missing = progress.missing.map((key) => t(`setupStatus.steps.${key}`)).join(", ")
  return (
    <span
      className="flex items-center gap-2"
      title={progress.complete ? undefined : t("setupStatus.missing", { list: missing })}
    >
      <span className="h-1.5 w-10 overflow-hidden rounded-full bg-muted">
        <span
          className={cn(
            "block h-full rounded-full",
            progress.complete ? "bg-success" : "bg-warning"
          )}
          style={{ width: `${String((progress.done / progress.total) * 100)}%` }}
        />
      </span>
      <span className="tabular text-xs">
        {progress.done}/{progress.total}
      </span>
      {progress.complete ? null : (
        <span className="sr-only">{t("setupStatus.missing", { list: missing })}</span>
      )}
    </span>
  )
}

export function BackupCell({ row, t }: { row: TenantRow; t: TFunction }) {
  const backup = row.backup
  if (!backup) {
    return <span className="text-xs text-muted-foreground">{t("backup.list.none")}</span>
  }
  const ok = backup.status === "succeeded"
  return (
    <span
      title={formatDateTime(backup.at)}
      className={cn("tabular text-xs", ok ? "" : "font-medium text-destructive-text")}
    >
      {ok
        ? formatRelative(backup.at)
        : t("tenants.fleet.backupFailed", { when: formatRelative(backup.at) })}
    </span>
  )
}
