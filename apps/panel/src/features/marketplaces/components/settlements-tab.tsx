import { useQuery } from "@tanstack/react-query"
import { RefreshCw } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { formatDate, formatDateTime } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { settlementsQuery, useRefreshSettlements } from "@/features/marketplaces/finance-api"
import type { SettlementOrder, SettlementTotals } from "@/features/marketplaces/finance-api"
import { formatLira } from "@/features/marketplaces/price-rule"
import { errorText } from "@/lib/errors"

const P = "marketplaces.settlements"
const DAY_MS = 24 * 60 * 60 * 1000

/** A day in Turkey as `YYYY-MM-DD`. */
const dayOf = (at: number) => new Date(at + 3 * 60 * 60 * 1000).toISOString().slice(0, 10)

const TOTALS: (keyof SettlementTotals)[] = ["sales", "returns", "discounts", "commission", "net"]

/**
 * The Hakediş tab (entegrator-ozellikleri.md §7.1): the marketplace's
 * settlement statement for a period, its totals and one line an order
 * (package): sales, discounts, returns, the commission it took and the
 * net it pays, with the payment date. Read only; never our books. The
 * statement is read daily; "Yenile" reads it now.
 */
export function SettlementsTab({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const fromId = useId()
  const toId = useId()
  const [period, setPeriod] = useState(() => ({
    from: dayOf(Date.now() - 30 * DAY_MS),
    to: dayOf(Date.now()),
  }))
  const settlements = useQuery(settlementsQuery(channel, period))
  const refresh = useRefreshSettlements(channel)
  const canRefresh = useCan("settings")
  const data = settlements.data

  const money = (kurus: number) => formatLira(kurus)
  const columns: Column<SettlementOrder>[] = [
    {
      key: "order",
      header: t(`${P}.columns.order`),
      fill: true,
      cell: (row) => (
        <div className="flex flex-col">
          <span className="font-medium">{row.order_number}</span>
          {row.package_id ? (
            <span className="text-xs text-muted-foreground">
              {t(`${P}.package`, { id: row.package_id })}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "sales",
      header: t(`${P}.totals.sales`),
      align: "right",
      cell: (row) => money(row.sales),
    },
    {
      key: "commission",
      header: t(`${P}.totals.commission`),
      align: "right",
      cell: (row) => money(row.commission),
    },
    { key: "net", header: t(`${P}.totals.net`), align: "right", cell: (row) => money(row.net) },
    {
      key: "payment",
      header: t(`${P}.columns.payment`),
      align: "right",
      className: "hidden md:table-cell",
      cell: (row) => (row.payment_at ? formatDate(row.payment_at) : t(`${P}.notPaid`)),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t(`${P}.intro`)}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor={fromId}>{t(`${P}.from`)}</Label>
          <Input
            id={fromId}
            type="date"
            placeholder="2026-12-01"
            value={period.from}
            max={period.to}
            onChange={(event) => {
              const from = event.target.value
              if (from) {
                setPeriod((was) => ({ ...was, from }))
              }
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={toId}>{t(`${P}.to`)}</Label>
          <Input
            id={toId}
            type="date"
            placeholder="2026-12-31"
            value={period.to}
            min={period.from}
            onChange={(event) => {
              const to = event.target.value
              if (to) {
                setPeriod((was) => ({ ...was, to }))
              }
            }}
          />
        </div>
        {canRefresh ? (
          <Button
            type="button"
            variant="outline"
            className="ml-auto"
            disabled={refresh.isPending}
            onClick={() => {
              refresh.mutate(undefined, {
                onSuccess: () => toast.success(t(`${P}.refreshed`)),
                onError: (error) => toast.error(errorText(t, error)),
              })
            }}
          >
            <RefreshCw />
            {t(`${P}.refresh`)}
          </Button>
        ) : null}
      </div>
      {data ? (
        <p className="text-xs text-muted-foreground">
          {data.synced_at
            ? t(`${P}.syncedAt`, { at: formatDateTime(data.synced_at) })
            : t(`${P}.neverSynced`)}
          {data.truncated ? ` · ${t(`${P}.truncated`)}` : ""}
        </p>
      ) : null}
      {settlements.isError ? (
        <ErrorState
          text={errorText(t, settlements.error)}
          onRetry={() => void settlements.refetch()}
        />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {TOTALS.map((key) => (
              <div key={key} className="rounded-lg border bg-card p-3 shadow-card">
                <dt className="text-xs text-muted-foreground">{t(`${P}.totals.${key}`)}</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {data ? money(data.totals[key]) : "—"}
                </dd>
              </div>
            ))}
          </dl>
          <div className="overflow-hidden rounded-lg border bg-card">
            <DataTable
              columns={columns}
              rows={data?.orders}
              rowKey={(row) => `${row.order_number}|${row.package_id ?? ""}`}
              loading={!data}
              stale={settlements.isPlaceholderData}
              empty={t(`${P}.empty`)}
            />
          </div>
          {data && data.order_count > data.orders.length ? (
            <p className="text-xs text-muted-foreground">
              {t(`${P}.moreOrders`, { shown: data.orders.length, count: data.order_count })}
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
