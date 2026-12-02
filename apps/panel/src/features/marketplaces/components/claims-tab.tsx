import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import {
  CLAIM_FILTERS,
  CLAIMS_PAGE_SIZE,
  claimTimeLeft,
  claimsQuery,
} from "@/features/marketplaces/claims-api"
import type { ClaimFilter, MarketplaceClaim } from "@/features/marketplaces/claims-api"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { ClaimDecisionDialog } from "@/features/marketplaces/components/claim-decision-dialog"
import type { ClaimDecisionKind } from "@/features/marketplaces/components/claim-decision-dialog"
import { errorText } from "@/lib/errors"

const C = "marketplaces.claims"

/** The clock the countdown reads, moved once a minute. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
    }, 60_000)
    return () => {
      clearInterval(timer)
    }
  }, [])
  return now
}

function TimeLeft({ claim, now }: { claim: MarketplaceClaim; now: number }) {
  const { t } = useTranslation()
  const left = claimTimeLeft(claim, now)
  if (!left) {
    return <span className="text-muted-foreground">—</span>
  }
  return (
    <span
      className={left.urgent ? "font-medium text-destructive-text" : undefined}
      data-testid="claim-time-left"
      data-urgent={left.urgent || undefined}
      title={claim.deadline_at ? formatDateTime(claim.deadline_at) : undefined}
    >
      {left.over
        ? t(`${C}.overdue`)
        : t(`${C}.timeLeft`, { hours: left.hours, minutes: left.minutes })}
    </span>
  )
}

/**
 * The Returns tab (T-P8): the marketplace's claims, the open ones by their
 * deadline first, the time left before the marketplace accepts by itself
 * (red in the last 12 hours), "Onayla" and "Reddet" on a waiting one for
 * those who handle orders.
 */
export function ClaimsTab({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const canDecide = useCan("orders")
  const now = useMinuteClock()
  const [status, setStatus] = useState<ClaimFilter>("open")
  const [page, setPage] = useState(0)
  const [deciding, setDeciding] = useState<{
    claim: MarketplaceClaim
    kind: ClaimDecisionKind
  } | null>(null)
  const claims = useQuery(claimsQuery(channel, status, page))
  const rows = claims.data?.claims

  const columns: Column<MarketplaceClaim>[] = [
    {
      key: "order",
      header: t(`${C}.columns.order`),
      cell: (claim) =>
        claim.order_id ? (
          <Link to="/orders/$id" params={{ id: claim.order_id }} className="underline">
            {claim.remote_order_number}
          </Link>
        ) : (
          <span>{claim.remote_order_number}</span>
        ),
    },
    {
      key: "items",
      header: t(`${C}.columns.items`),
      fill: true,
      cell: (claim) => (
        <ul className="flex min-w-0 flex-col gap-1 text-[13px]">
          {claim.items.map((item) => (
            <li key={item.remote_item_id} className="flex flex-col">
              {item.product_title ? (
                <span className="font-medium" data-testid="claim-item-title">
                  {item.product_title}
                  {item.variant_title ? (
                    <span className="font-normal text-muted-foreground">
                      {` · ${item.variant_title}`}
                    </span>
                  ) : null}
                </span>
              ) : null}
              <span>
                {item.reason_name ??
                  t(`${C}.reasons.${item.reason}`, { defaultValue: item.reason })}
              </span>
              {item.customer_note ? (
                <span className="break-words whitespace-pre-wrap text-muted-foreground">
                  {item.customer_note}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ),
    },
    {
      key: "status",
      header: t(`${C}.columns.status`),
      cell: (claim) => (
        <div className="flex flex-col text-[13px]">
          <span>{t(`${C}.statuses.${claim.status}`)}</span>
          {claim.auto_accepted ? (
            <span className="text-muted-foreground">{t(`${C}.autoAccepted`)}</span>
          ) : null}
          {claim.decision_error ? (
            <span className="text-destructive-text">{claim.decision_error}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "left",
      header: t(`${C}.columns.left`),
      cell: (claim) => <TimeLeft claim={claim} now={now} />,
    },
    {
      key: "action",
      header: <span className="sr-only">{t(`${C}.columns.action`)}</span>,
      align: "right",
      cell: (claim) =>
        canDecide && claim.status === "waiting" ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setDeciding({ claim, kind: "reject" })
              }}
            >
              {t(`${C}.reject`)}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setDeciding({ claim, kind: "approve" })
              }}
            >
              {t(`${C}.approve`)}
            </Button>
          </div>
        ) : null,
    },
  ]

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <FilterTabs
        label={t(`${C}.stateLabel`)}
        value={status}
        onChange={(next) => {
          setStatus(next)
          setPage(0)
        }}
        tabs={CLAIM_FILTERS.map((key) => ({ key, label: t(`${C}.filters.${key}`) }))}
      />
      {claims.isError ? (
        <ErrorState text={errorText(t, claims.error)} onRetry={() => void claims.refetch()} />
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(claim) => claim.id}
          loading={!rows}
          stale={claims.isPlaceholderData}
          empty={t(`${C}.empty`)}
        />
      )}
      {claims.data && claims.data.count > CLAIMS_PAGE_SIZE ? (
        <Pagination
          page={page}
          pageSize={CLAIMS_PAGE_SIZE}
          count={claims.data.count}
          onPageChange={setPage}
        />
      ) : null}
      <ClaimDecisionDialog
        key={deciding ? `${deciding.claim.id}-${deciding.kind}` : "none"}
        channel={channel}
        claim={deciding?.claim ?? null}
        kind={deciding?.kind ?? "approve"}
        onClose={() => {
          setDeciding(null)
        }}
      />
    </div>
  )
}
