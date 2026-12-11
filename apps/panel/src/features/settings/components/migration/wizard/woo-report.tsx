import { Info, Loader2, PauseCircle, RotateCcw } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useRestartMigration } from "@/features/settings/api/migration"
import type { MigrationJob } from "@/features/settings/api/migration"
import { notMovedOf } from "@/features/settings/api/migration-woocommerce"
import type { WooReport } from "@/features/settings/api/migration-woocommerce"
import { errorText } from "@/lib/errors"
import { formatCount } from "@qticaret/admin-ui/lib/format"

const W = "settings.migration.woocommerce"

/**
 * "Taşınmayanlar": every kind a WooCommerce run read and did not move,
 * with its count and one line of why or what to do (nothing skipped
 * silently); then how many problem rows only the report holds.
 */
export function WooNotMoved({ report }: { report: WooReport }) {
  const { t } = useTranslation()
  const rows = notMovedOf(report)
  if (rows.length === 0 && report.problemsOmitted === 0) {
    return null
  }
  return (
    <section className="flex flex-col gap-2" data-testid="woo-not-moved">
      {rows.length > 0 ? (
        <>
          <h3 className="text-sm font-medium">{t(`${W}.notMoved.title`)}</h3>
          <ul className="flex flex-col divide-y rounded-xl border bg-card shadow-card">
            {rows.map(([kind, count]) => (
              <li
                key={kind}
                className="grid gap-x-4 gap-y-0.5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-baseline"
              >
                <span className="text-sm">
                  <span className="font-medium tabular-nums">{formatCount(count)}</span>{" "}
                  {t(`${W}.notMoved.kinds.${kind}`)}
                </span>
                <span className="text-[13px] text-muted-foreground">
                  {t(`${W}.notMoved.why.${kind}`)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {report.problemsOmitted > 0 ? (
        <p className="flex items-start gap-2 rounded-md bg-muted/60 px-3 py-2 text-[13px] text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t(`${W}.problemsOmitted`, { count: formatCount(report.problemsOmitted) })}
        </p>
      ) : null}
    </section>
  )
}

interface WooPausedProps {
  report: WooReport
  /** The run the summary names (`run_id`): the one the restart route continues. */
  runId: string | null
  /** The continued run's job, for the wizard to follow. */
  onRestarted: (job: MigrationJob) => void
}

/**
 * A run the site paused (a budget spent, busy, out of reach): what moved
 * stays; one button continues it from where it stopped (the restart route
 * reads only what is left).
 */
export function WooPaused({ report, runId, onRestarted }: WooPausedProps) {
  const { t } = useTranslation()
  const resume = useRestartMigration()
  if (!report.paused) {
    return null
  }
  return (
    <section
      className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      role="status"
      data-testid="woo-paused"
    >
      <p className="flex items-start gap-2 text-sm">
        <PauseCircle className="mt-0.5 size-4 shrink-0 text-warning-text" aria-hidden="true" />
        <span>
          <span className="font-medium">{t(`${W}.paused.title`)}</span> {report.paused.message}{" "}
          {t(`${W}.paused.kept`)}
        </span>
      </p>
      <Button
        className="shrink-0 self-start sm:self-auto"
        disabled={runId === null || resume.isPending}
        onClick={() => {
          if (runId) {
            resume.mutate(runId, {
              onSuccess: (job) => {
                toast.success(t(`${W}.paused.resumed`))
                onRestarted(job)
              },
              onError: (failure) => toast.error(errorText(t, failure)),
            })
          }
        }}
      >
        {resume.isPending ? <Loader2 className="animate-spin" /> : <RotateCcw />}
        {t(`${W}.paused.resume`)}
      </Button>
    </section>
  )
}
