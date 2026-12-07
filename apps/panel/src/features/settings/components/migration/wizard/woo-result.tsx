import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { useAccountActions } from "@/features/settings/account-actions"
import type { MigrationJob } from "@/features/settings/api/migration"
import type { RunSummary } from "@/features/settings/api/migration-overview"
import { WOOCOMMERCE_PROVIDER, wooTiles } from "@/features/settings/api/migration-woocommerce"
import type { WooReport } from "@/features/settings/api/migration-woocommerce"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import { WooKeyRemoval } from "@/features/settings/components/migration/woo-key-removal"
import { WooNotMoved, WooPaused } from "@/features/settings/components/migration/wizard/woo-report"
import { formatCount, formatDate } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"

const W = "settings.migration.woocommerce.result"

interface WooResultProps {
  job: MigrationJob
  summary: RunSummary
  report: WooReport
  onRestarted: (job: MigrationJob) => void
}

/**
 * A WooCommerce run's result (adr/0042): customers new and found, guest
 * buyers, orders added and updated, problems; a pause with its resume;
 * what did not move; once the move is done, the offer to delete the key
 * (security follow-up L3).
 */
export function WooResult({ job, summary, report, onRestarted }: WooResultProps) {
  const { t } = useTranslation()
  const accounts = useQuery(providerAccountsQuery())
  const actions = useAccountActions(WOOCOMMERCE_PROVIDER, "WooCommerce", "settings.migration")
  const saved = accounts.data?.accounts.some(
    (each) => each.provider === WOOCOMMERCE_PROVIDER && each.state !== "not_configured"
  )
  const tiles = wooTiles(summary, report)
  const runId = (job.result_summary as { run_id?: unknown } | null | undefined)?.run_id
  return (
    <>
      <WooPaused
        report={report}
        runId={typeof runId === "string" ? runId : null}
        onRestarted={onRestarted}
      />
      <ul
        className={cn(
          "grid grid-cols-2 items-stretch gap-3",
          tiles.length === 6 ? "md:grid-cols-3 xl:grid-cols-6" : "md:grid-cols-4"
        )}
        data-testid="woo-tiles"
      >
        {tiles.map(([tile, value]) => (
          <li
            key={tile}
            className="flex h-full flex-col gap-0.5 rounded-lg border bg-card px-4 py-3 shadow-card"
          >
            <span
              className={cn(
                "text-xl font-semibold tabular-nums",
                tile === "problems" && value > 0 && "text-warning-text"
              )}
            >
              {formatCount(value)}
            </span>
            <span className="text-[13px] text-muted-foreground">{t(`${W}.tiles.${tile}`)}</span>
          </li>
        ))}
      </ul>
      {report.since ? (
        <p className="text-[13px] text-muted-foreground">
          {t(`${W}.since`, { date: formatDate(report.since) })}
        </p>
      ) : null}
      <WooNotMoved report={report} />
      {summary.mode === "apply" && !report.paused && saved ? (
        <WooKeyRemoval actions={actions} variant="offer" />
      ) : null}
    </>
  )
}
