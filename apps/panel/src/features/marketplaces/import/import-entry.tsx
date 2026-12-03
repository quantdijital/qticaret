import { useQuery } from "@tanstack/react-query"
import type { TFunction } from "i18next"
import { Link } from "@tanstack/react-router"
import { ArrowRight, Download, Loader2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { CHANNEL_NAMES } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { currentRunQuery, isActive } from "@/features/marketplaces/import/import-api"
import type { ImportRun } from "@/features/marketplaces/import/import-api"
import { stockWaitingOf } from "@/features/marketplaces/import/stock-review-api"
import { StockWaitingAlert } from "@/features/marketplaces/import/stock-waiting"
import { productsQuery } from "@/features/marketplaces/listings-api"

const M = "marketplaces.import.entry"

/** The run's state in one sentence; null when there is nothing to tell. */
function runLine(t: TFunction, run: ImportRun): string | null {
  const c = run.counts
  switch (run.status) {
    case "queued":
    case "scanning":
      return t(`${M}.scanning`, { count: c.total, formatted: formatCount(c.total) })
    case "ready":
      return t(`${M}.ready`, { count: c.total, formatted: formatCount(c.total) })
    case "importing":
      return t(`${M}.importing`, {
        done: formatCount(c.done + c.failed),
        total: formatCount(c.done + c.failed + c.selected),
      })
    case "done":
      return t(`${M}.done`, {
        created: formatCount(c.created_products),
        linked: formatCount(c.linked_products),
        failed: formatCount(c.failed),
        waiting: formatCount(c.unresolved),
      })
    case "failed":
      return run.import_started_at ? t(`${M}.failed`) : null
    case "cancelled":
      return null
  }
}

/**
 * The way in to "Pazaryerinden ürün çek" on the Products tab: an invite
 * when the shop has nothing on the channel yet, the button otherwise,
 * and a run's state (scanning, waiting for review, importing, the last
 * result) with a way back to it.
 */
function EntryState({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const name = CHANNEL_NAMES[channel]
  const current = useQuery(currentRunQuery(channel, false))
  const listed = useQuery(productsQuery(channel, { q: "", listed: "listed", page: 0 }))
  const run = current.data ?? null
  const line = run ? runLine(t, run) : null
  const go = (label: string, primary = true) => (
    <Button asChild size="sm" variant={primary ? "default" : "outline"}>
      <Link to="/settings/marketplaces/$channel/import" params={{ channel }}>
        {label}
      </Link>
    </Button>
  )

  if (line && run) {
    return (
      <Alert data-testid="import-entry-run">
        {isActive(run) ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          <Download aria-hidden="true" />
        )}
        <AlertDescription>
          <span className="font-medium text-foreground">{t(`${M}.runTitle`, { name })}</span>
          <span>{line}</span>
        </AlertDescription>
        <AlertAction>
          {run.status === "done" || run.status === "failed"
            ? go(t(`${M}.open`), false)
            : go(t(`${M}.continue`))}
        </AlertAction>
      </Alert>
    )
  }
  if (!current.isPending && listed.data?.count === 0) {
    return (
      <section
        className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-card p-8 text-center"
        data-testid="import-entry-invite"
      >
        <Download className="size-8 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-base font-semibold">{t(`${M}.inviteTitle`, { name })}</h2>
        <p className="max-w-lg text-sm text-muted-foreground">{t(`${M}.inviteText`, { name })}</p>
        <Button asChild>
          <Link to="/settings/marketplaces/$channel/import" params={{ channel }}>
            {t(`${M}.action`)}
            <ArrowRight />
          </Link>
        </Button>
      </section>
    )
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
      <p className="text-sm text-muted-foreground">{t(`${M}.hint`, { name })}</p>
      {go(t(`${M}.action`))}
    </div>
  )
}

/**
 * The entry, and above it the call to the stock review when listings of
 * a finished run wait for the seller's stock choice (contract change 4).
 */
export function ImportEntry({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const current = useQuery(currentRunQuery(channel, false))
  const run = current.data ?? null
  const waiting = run && !isActive(run) ? stockWaitingOf(run) : 0
  if (waiting === 0) {
    return <EntryState channel={channel} />
  }
  return (
    <div className="flex flex-col gap-3">
      <StockWaitingAlert
        count={waiting}
        action={
          <Button asChild size="sm">
            <Link
              to="/settings/marketplaces/$channel/import"
              params={{ channel }}
              search={{ stock: true }}
            >
              {t("marketplaces.import.stock.open")}
            </Link>
          </Button>
        }
      />
      <EntryState channel={channel} />
    </div>
  )
}
