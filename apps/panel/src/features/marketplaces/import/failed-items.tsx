import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { RotateCcw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  IMPORT_PAGE_SIZE,
  itemsQuery,
  useRetryFailed,
} from "@/features/marketplaces/import/import-api"
import type { ImportItem, ImportRun } from "@/features/marketplaces/import/import-api"
import { itemErrorKey } from "@/features/marketplaces/import/import-model"
import { RemoteThumb } from "@/features/marketplaces/import/import-parts"
import { errorText } from "@/lib/errors"
import { purchasesAllowed } from "@/lib/connection"

const M = "marketplaces.import.failed"
/** A plan limit is fixed on the plan page, not by trying again. */
const PLAN_LIMIT = "plan_limit"

/**
 * The items the import could not make: each with what went wrong in the
 * panel's words and "Yeniden dene"; all of them at once at the top.
 */
export function FailedItems({
  channel,
  run,
  writable,
}: {
  channel: MarketplaceChannel
  run: ImportRun
  writable: boolean
}) {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const items = useQuery(itemsQuery(channel, run.id, { status: "failed", page }))
  const retry = useRetryFailed(channel)
  const rows = items.data?.items
  const again = (ids?: string[]) => {
    retry.mutate(
      { runId: run.id, ...(ids ? { ids } : {}) },
      {
        onSuccess: () => {
          toast.success(t(`${M}.retried`))
        },
        onError: (error) => {
          toast.error(errorText(t, error))
        },
      }
    )
  }
  const planLimited = rows?.some((item) => item.error_code === PLAN_LIMIT) ?? false

  const columns: Column<ImportItem>[] = [
    {
      key: "product",
      header: t(`${M}.columns.product`),
      fill: true,
      cell: (item) => (
        <div className="flex min-w-0 items-center gap-3">
          <RemoteThumb src={item.image_url} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-medium" title={item.title}>
              {item.title}
            </span>
            <span
              className="text-[13px] whitespace-normal text-destructive-text"
              data-testid="failed-item-error"
            >
              {t(itemErrorKey(item.error_code))}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "attempts",
      header: t(`${M}.columns.attempts`),
      align: "right",
      className: "hidden sm:table-cell",
      cell: (item) => <span className="tabular-nums">{formatCount(item.attempts)}</span>,
    },
    {
      key: "action",
      header: <span className="sr-only">{t(`${M}.columns.action`)}</span>,
      align: "right",
      cell: (item) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!writable || retry.isPending}
          aria-label={t(`${M}.retryFor`, { title: item.title })}
          onClick={() => {
            again([item.id])
          }}
        >
          <RotateCcw />
          {t(`${M}.retry`)}
        </Button>
      ),
    },
  ]

  return (
    <SectionCard
      title={t(`${M}.title`, { count: run.counts.failed })}
      description={t(`${M}.hint`)}
      flush
      action={
        <Button
          type="button"
          size="sm"
          disabled={!writable || retry.isPending}
          onClick={() => {
            again()
          }}
        >
          <RotateCcw />
          {t(`${M}.retryAll`, { count: run.counts.failed })}
        </Button>
      }
    >
      {planLimited ? (
        <p className="px-5 pb-3 text-sm text-muted-foreground">
          {t(`${M}.planLimit`)}{" "}
          {purchasesAllowed() ? (
            <Link
              to="/settings/subscription"
              className="text-primary-text underline-offset-4 hover:underline"
            >
              {t(`${M}.seePlan`)}
            </Link>
          ) : null}
        </p>
      ) : null}
      {items.isError ? (
        <ErrorState text={errorText(t, items.error)} onRetry={() => void items.refetch()} />
      ) : (
        <div className="overflow-x-auto">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(item) => item.id}
            loading={!rows}
            stale={items.isPlaceholderData}
            empty={t(`${M}.empty`)}
          />
        </div>
      )}
      {items.data && items.data.count > IMPORT_PAGE_SIZE ? (
        <Pagination
          page={page}
          pageSize={IMPORT_PAGE_SIZE}
          count={items.data.count}
          onPageChange={setPage}
        />
      ) : null}
    </SectionCard>
  )
}
