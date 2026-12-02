import { useTranslation } from "react-i18next"
import { formatCount, formatDate } from "@qticaret/admin-ui/lib/format"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { OperationStrip } from "@/features/provisioning/components/operation-strip"
import type { Operations } from "@/features/provisioning/operations"
import { Part } from "./fleet-card"

/** The last two weeks' runs per day: a column each, failures on top in red; no axes, the sums in words. */
function Tally({ days }: { days: Operations["days"] }) {
  const { t } = useTranslation()
  const max = Math.max(...days.map((day) => day.succeeded + day.failed), 1)
  const succeeded = days.reduce((sum, day) => sum + day.succeeded, 0)
  const failed = days.reduce((sum, day) => sum + day.failed, 0)
  const first = days[0]
  const last = days.at(-1)
  return (
    <Part
      title={t("overview.ops.tally")}
      figure={t("overview.ops.tallySum", {
        succeeded: formatCount(succeeded),
        failed: formatCount(failed),
      })}
    >
      <div
        role="img"
        aria-label={t("overview.ops.tallyLabel", {
          succeeded: formatCount(succeeded),
          failed: formatCount(failed),
        })}
        className="flex h-12 items-end gap-[3px]"
      >
        {days.map((day) => {
          const total = day.succeeded + day.failed
          return (
            <div
              key={day.day}
              title={`${formatDate(day.day)}: ${String(day.succeeded)} / ${String(day.failed)}`}
              className="flex h-full min-w-0 flex-1 flex-col justify-end"
            >
              {total === 0 ? (
                <div className="h-px bg-border" />
              ) : (
                <div
                  className="flex flex-col overflow-hidden rounded-[2px]"
                  style={{ height: `${String((total / max) * 100)}%` }}
                >
                  {day.failed > 0 ? (
                    <div className="bg-destructive" style={{ flexGrow: day.failed }} />
                  ) : null}
                  {day.succeeded > 0 ? (
                    <div className="bg-muted-foreground/40" style={{ flexGrow: day.succeeded }} />
                  ) : null}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {first && last ? (
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{formatDate(first.day)}</span>
          <span>{t("overview.ops.today")}</span>
        </div>
      ) : null}
    </Part>
  )
}

/**
 * The fleet's operations (stage one): what runs now, each as an
 * OperationStrip with its live clock; how many failed this week (listed,
 * with their step and reason, among the shops needing attention); and the
 * last two weeks' runs per day. Owner and
 * operator only (the runs are theirs to read).
 */
export function OperationsCard({ operations }: { operations: Operations }) {
  const { t } = useTranslation()
  const { running, counts } = operations
  return (
    <SectionCard
      title={t("overview.ops.title")}
      description={
        counts.running > 0
          ? t("overview.ops.running", { count: counts.running })
          : t("overview.ops.quiet")
      }
    >
      <div className="flex flex-1 flex-col gap-5">
        {running.length > 0 ? (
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
        ) : null}
        {counts.failed_7d > 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {t("overview.ops.failedNote", { count: counts.failed_7d })}
          </p>
        ) : null}
        <div className="mt-auto">
          <Tally days={operations.days} />
        </div>
      </div>
    </SectionCard>
  )
}
