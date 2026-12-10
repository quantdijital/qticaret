import { Link } from "@tanstack/react-router"
import { CircleAlert, ImageOff, Loader2, Package, Play, ScanSearch } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { DistributionBar } from "@qticaret/admin-ui/patterns/distribution-bar"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { StatCard } from "@qticaret/admin-ui/patterns/stat-card"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { CHANNEL_PATHS } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  useCancelRun,
  useRetryFailed,
  useStartScan,
} from "@/features/marketplaces/import/import-api"
import type { ImportRun } from "@/features/marketplaces/import/import-api"
import { serverErrorKey } from "@/features/marketplaces/import/import-model"
import { FailedItems } from "@/features/marketplaces/import/failed-items"
import { StockReviewDialog } from "@/features/marketplaces/import/stock-review-dialog"
import { stockWaitingOf } from "@/features/marketplaces/import/stock-review-api"
import { StockWaitingAlert } from "@/features/marketplaces/import/stock-waiting"
import { errorText } from "@/lib/errors"

const M = "marketplaces.import.progress"

/**
 * Aktar, while it runs and after: done, failed and waiting as one bar and
 * "Durdur"; then the counts, "Ürünlere git", the failed items with their
 * reason and "Yeniden dene", pictures that did not come as a soft note,
 * and the waiting conflicts' way back to the list.
 */
export function ImportProgressStep({
  channel,
  run,
  writable,
  onReview,
  stockReview = false,
}: {
  channel: MarketplaceChannel
  run: ImportRun
  writable: boolean
  onReview: () => void
  /** Open the stock review at once (the address asked for it). */
  stockReview?: boolean
}) {
  const { t } = useTranslation()
  const stockWaiting = stockWaitingOf(run)
  const [reviewing, setReviewing] = useState(stockReview)
  const cancel = useCancelRun(channel)
  const rescan = useStartScan(channel)
  const resume = useRetryFailed(channel)
  const { counts } = run
  const bar = (
    <DistributionBar
      label={t(`${M}.barLabel`)}
      portions={[
        { key: "done", label: t(`${M}.done`), value: counts.done, tone: "success" },
        { key: "failed", label: t(`${M}.failed`), value: counts.failed, tone: "danger" },
        { key: "pending", label: t(`${M}.pending`), value: counts.selected, tone: "neutral" },
      ]}
    />
  )

  if (run.status === "importing") {
    const total = counts.done + counts.failed + counts.selected
    return (
      <SectionCard title={t(`${M}.runningTitle`)} description={t(`${M}.runningHint`)}>
        <div className="flex flex-col gap-4" data-testid="import-importing">
          <div className="flex items-center gap-3 text-sm" aria-live="polite">
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
            {t(`${M}.counter`, {
              done: formatCount(counts.done + counts.failed),
              total: formatCount(total),
            })}
          </div>
          {bar}
          {writable ? (
            <div>
              <Button
                type="button"
                variant="cancel"
                disabled={cancel.isPending || run.cancel_requested}
                onClick={() => {
                  cancel.mutate(run.id)
                }}
              >
                {run.cancel_requested ? t(`${M}.stopping`) : t(`${M}.stop`)}
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">{t(`${M}.stopHint`)}</p>
            </div>
          ) : null}
          {cancel.isError ? (
            <p className="text-sm text-destructive-text">{errorText(t, cancel.error)}</p>
          ) : null}
        </div>
      </SectionCard>
    )
  }

  const draft = run.options ? !run.options.publish : true
  return (
    <div className="flex flex-col gap-4" data-testid="import-result">
      {run.status === "failed" ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>
            {t(serverErrorKey(run.last_error), {
              defaultValue: t("marketplaces.import.serverErrors.unknown"),
            })}
          </AlertDescription>
        </Alert>
      ) : null}
      {run.status === "cancelled" ? (
        <p className="text-sm text-muted-foreground">{t(`${M}.cancelled`)}</p>
      ) : null}
      {stockWaiting > 0 ? (
        <StockWaitingAlert
          count={stockWaiting}
          action={
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setReviewing(true)
              }}
            >
              {t("marketplaces.import.stock.open")}
            </Button>
          }
        />
      ) : null}
      <StockReviewDialog
        channel={channel}
        run={run}
        writable={writable}
        open={reviewing && stockWaiting > 0}
        onOpenChange={setReviewing}
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label={t(`${M}.created`)} value={formatCount(counts.created_products)} />
        <StatCard label={t(`${M}.linked`)} value={formatCount(counts.linked_products)} />
        <StatCard label={t(`${M}.failed`)} value={formatCount(counts.failed)} />
        <StatCard label={t(`${M}.waiting`)} value={formatCount(counts.unresolved)} />
        {/* The scan's skips and the seller's (walk UX: "Atlanacak 0" after skipping some) */}
        <StatCard
          label={t(`${M}.skipped`)}
          value={formatCount(counts.by_action?.skip ?? counts.skip)}
        />
      </div>
      {bar}
      {counts.image_failures > 0 ? (
        <p
          className="flex items-start gap-2 text-sm text-muted-foreground"
          data-testid="import-image-note"
        >
          <ImageOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t(`${M}.imageNote`, { count: counts.image_failures })}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/products" search={{ status: draft ? "draft" : "published", sort: "newest" }}>
            <Package />
            {t(`${M}.toProducts`)}
          </Link>
        </Button>
        {/* A stopped import's queued items go on with "retry" (contract change 2) */}
        {run.status === "cancelled" && counts.failed === 0 && counts.selected > 0 ? (
          <Button
            type="button"
            variant="outline"
            disabled={!writable || resume.isPending}
            onClick={() => {
              resume.mutate({ runId: run.id })
            }}
          >
            <Play />
            {t(`${M}.resume`, { count: counts.selected })}
          </Button>
        ) : null}
        {run.status === "done" && counts.unresolved > 0 ? (
          <Button type="button" variant="outline" onClick={onReview}>
            {t(`${M}.reviewWaiting`, { count: counts.unresolved })}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          disabled={!writable || rescan.isPending}
          onClick={() => {
            rescan.mutate({ include_archived: false })
          }}
        >
          <ScanSearch />
          {t(`${M}.rescan`)}
        </Button>
      </div>
      {rescan.isError || resume.isError ? (
        <p className="text-sm text-destructive-text">
          {errorText(t, rescan.error ?? resume.error)}
        </p>
      ) : null}
      {counts.failed > 0 ? <FailedItems channel={channel} run={run} writable={writable} /> : null}
      <p className="text-sm text-muted-foreground">
        {t(`${M}.issuesPointer`)}{" "}
        <Link
          to={CHANNEL_PATHS[channel]}
          search={{ part: "issues", trigger: "import_failed" }}
          className="text-primary-text underline-offset-4 hover:underline"
        >
          {t(`${M}.issuesLink`)}
        </Link>
      </p>
    </div>
  )
}
