import { useQuery } from "@tanstack/react-query"
import { Link2, Send, Tag } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { ListingBadge } from "@/features/marketplaces/components/listing-badge"
import { NetCell } from "@/features/marketplaces/components/net-cell"
import { PriceOverrideDialog } from "@/features/marketplaces/components/price-override-dialog"
import { canSend, waitingIds } from "@/features/marketplaces/listing-state"
import {
  PRODUCTS_PAGE_SIZE,
  productsQuery,
  statusQuery,
} from "@/features/marketplaces/listings-api"
import type { MarketplaceProductRow, ProductsFilter } from "@/features/marketplaces/listings-api"
import { useSendListings } from "@/features/marketplaces/use-send-listings"
import { ProductThumb } from "@/features/products/components/product-thumb"
import { errorText } from "@/lib/errors"

const P = "marketplaces.products"

/**
 * The Products tab (standard §3): our products a page at a time with their
 * badge on the channel; pick some and "Gönder", or send a changed one from
 * its row; a listed one's "Fiyat" opens its own price (T-P4). A channel without listing writes (`writable` false) shows the
 * list and its badges only. Content never leaves on its own.
 */
export function ProductsTab({
  channel,
  writable,
}: {
  channel: MarketplaceChannel
  writable: boolean
}) {
  const { t } = useTranslation()
  const [filter, setFilter] = useState<ProductsFilter>({ q: "", listed: "all", page: 0 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const products = useQuery(productsQuery(channel, filter))
  const status = useQuery(statusQuery(channel))
  const sending = useSendListings(channel)
  // A listing's own price: those who change the shop's settings (the server refuses the rest)
  const canPrice = useCan("settings")
  const [pricing, setPricing] = useState<{ id: string; title: string } | null>(null)
  const ready = writable && canSend(status.data) && !sending.busy
  const rows = products.data?.products
  const waiting = waitingIds(rows ?? [])

  const columns: Column<MarketplaceProductRow>[] = [
    {
      key: "product",
      header: t(`${P}.columns.product`),
      fill: true,
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <ProductThumb src={row.thumbnail} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-medium" title={row.title}>
              {row.title}
            </span>
            <span className="text-xs text-muted-foreground">
              {t(`${P}.variants`, { count: row.variant_count })}
              {row.status !== "published" ? ` · ${t(`${P}.notPublished`)}` : ""}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "state",
      header: t(`${P}.columns.state`),
      cell: (row) =>
        row.listing ? (
          <ListingBadge state={row.listing} />
        ) : (
          <span className="text-sm text-muted-foreground">{t(`${P}.notListed`)}</span>
        ),
    },
    {
      key: "net",
      header: t(`${P}.columns.net`),
      align: "right",
      className: "hidden md:table-cell",
      cell: (row) => <NetCell economics={row.economics} />,
    },
    ...(writable
      ? [
          {
            key: "action",
            header: <span className="sr-only">{t(`${P}.columns.action`)}</span>,
            align: "right" as const,
            cell: (row: MarketplaceProductRow) => (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {row.listing?.dirty ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!ready}
                    onClick={() => {
                      sending.send([row.id])
                    }}
                  >
                    <Send />
                    {t(`${P}.sendChanged`)}
                  </Button>
                ) : null}
                {canPrice && row.listing ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={t(`${P}.priceFor`, { title: row.title })}
                    onClick={() => {
                      setPricing({ id: row.id, title: row.title })
                    }}
                  >
                    <Tag />
                    {t(`${P}.price`)}
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="flex flex-col gap-4">
      {writable ? (
        <p className="text-sm text-muted-foreground">
          {t(`marketplaces.${channel}.approvalDelay`)}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t(`${P}.readOnly`)}</p>
      )}
      {sending.deferred ? (
        <Alert>
          <AlertDescription>
            {t(`${P}.deferred`, { count: sending.deferred.count })}
          </AlertDescription>
          <AlertAction>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!ready}
              onClick={() => {
                if (sending.deferred) {
                  sending.send(sending.deferred.ids)
                }
              }}
            >
              {t(`${P}.sendDeferred`)}
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={filter.q}
          onChange={(q) => {
            setFilter((was) => ({ ...was, q, page: 0 }))
          }}
          placeholder={t(`${P}.search`)}
          className="w-full sm:w-64"
        />
        {writable ? (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!ready}
              onClick={sending.matchAll}
              title={t(`${P}.matchHint`)}
            >
              <Link2 />
              {t(`${P}.match`)}
            </Button>
            {waiting.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                disabled={!ready}
                onClick={() => {
                  sending.send(waiting)
                }}
              >
                {t(`${P}.sendWaiting`, { count: waiting.length })}
              </Button>
            ) : null}
            <Button
              type="button"
              disabled={!ready || selected.size === 0}
              onClick={() => {
                sending.send([...selected])
                setSelected(new Set())
              }}
            >
              <Send />
              {selected.size > 0
                ? t(`${P}.sendSelected`, {
                    count: selected.size,
                    formatted: formatCount(selected.size),
                  })
                : t(`${P}.send`)}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        <FilterTabs
          label={t(`${P}.filterLabel`)}
          value={filter.listed}
          onChange={(listed) => {
            setFilter((was) => ({ ...was, listed, page: 0 }))
          }}
          tabs={(["all", "listed", "unlisted"] as const).map((key) => ({
            key,
            label: t(`${P}.filters.${key}`),
          }))}
        />
        {products.isError ? (
          <ErrorState text={errorText(t, products.error)} onRetry={() => void products.refetch()} />
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            loading={!rows}
            stale={products.isPlaceholderData}
            empty={t(`${P}.empty`)}
            {...(writable
              ? {
                  selection: {
                    selected,
                    onChange: setSelected,
                    rowLabel: (row: MarketplaceProductRow) => row.title,
                  },
                }
              : {})}
          />
        )}
        {products.data && products.data.count > PRODUCTS_PAGE_SIZE ? (
          <Pagination
            page={filter.page}
            pageSize={PRODUCTS_PAGE_SIZE}
            count={products.data.count}
            onPageChange={(page) => {
              setFilter((was) => ({ ...was, page }))
            }}
          />
        ) : null}
      </div>
      {writable ? (
        <PriceOverrideDialog
          channel={channel}
          product={pricing}
          onClose={() => {
            setPricing(null)
          }}
        />
      ) : null}
    </div>
  )
}
