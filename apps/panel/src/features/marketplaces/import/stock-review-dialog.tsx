import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CircleAlert, Warehouse } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { DetailDialog } from "@qticaret/admin-ui/patterns/detail-dialog"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { CHANNEL_NAMES } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  IMPORT_PAGE_SIZE,
  failureCode,
  itemsQuery,
} from "@/features/marketplaces/import/import-api"
import type { ImportItem, ImportRun } from "@/features/marketplaces/import/import-api"
import { serverErrorKey } from "@/features/marketplaces/import/import-model"
import { RemoteThumb } from "@/features/marketplaces/import/import-parts"
import {
  NO_LOCATION,
  STOCK_MISMATCH,
  differingVariants,
  ourQuantity,
  useResolveStock,
  zeroesListing,
} from "@/features/marketplaces/import/stock-review-api"
import type { StockUse } from "@/features/marketplaces/import/stock-review-api"
import { errorText } from "@/lib/errors"

const M = "marketplaces.import.stock"
/** Variant lines a row shows before "+N more". */
const VARIANT_LINES = 3

function Quantities({ item }: { item: ImportItem }) {
  const { t } = useTranslation()
  const shown = differingVariants(item)
  return (
    <ul className="flex flex-col text-[13px] text-muted-foreground" data-testid="stock-quantities">
      {shown.slice(0, VARIANT_LINES).map((variant, index) => {
        // The variant by its options, else its barcode or stock code
        const label = [
          Object.values(variant.options).join(" / "),
          variant.barcode ?? "",
          variant.stock_code ?? "",
        ].find((part) => part !== "")
        return (
          <li key={`${variant.barcode ?? ""}-${variant.stock_code ?? ""}-${String(index)}`}>
            {label ? <span className="text-foreground">{label}: </span> : null}
            {t(`${M}.quantities`, {
              ours: formatCount(ourQuantity(variant)),
              theirs: formatCount(variant.quantity),
            })}
          </li>
        )
      })}
      {shown.length > VARIANT_LINES ? (
        <li>{t(`${M}.moreVariants`, { count: shown.length - VARIANT_LINES })}</li>
      ) : null}
    </ul>
  )
}

/**
 * The listings that wait for the seller's stock choice: each item with
 * our number and the marketplace's per variant, and the two choices per
 * row and for the picked ones. "Pazaryerindeki stoku al" comes first (it
 * changes nothing on the marketplace); sending ours where it is 0 asks
 * first, as the listing goes out of stock. Resolved rows leave the list.
 */
export function StockReviewDialog({
  channel,
  run,
  writable,
  open,
  onOpenChange,
}: {
  channel: MarketplaceChannel
  run: ImportRun
  writable: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const name = CHANNEL_NAMES[channel]
  const [page, setPage] = useState(0)
  const [picked, setPicked] = useState<ReadonlyMap<string, ImportItem>>(new Map())
  const [asking, setAsking] = useState<ImportItem[] | null>(null)
  const [kitCount, setKitCount] = useState(0)
  const items = useQuery({
    ...itemsQuery(channel, run.id, { warning: STOCK_MISMATCH, page }),
    enabled: open,
  })
  const resolve = useResolveStock(channel, run.id)
  const rows = items.data?.items
  const selected = new Set(picked.keys())
  const busy = !writable || resolve.isPending
  const code = resolve.isError ? failureCode(resolve.error) : null

  const send = (chosen: ImportItem[], use: StockUse) => {
    setKitCount(0)
    resolve.mutate(
      { ids: chosen.map((item) => item.id), use },
      {
        onSuccess: (result) => {
          const kits = result.kept.filter((kept) => kept.reason === "stock_kit").length
          setKitCount(kits)
          if (result.updated > 0) {
            toast.success(t(`${M}.done.${use}`, { count: result.updated }))
          }
          setPicked(new Map())
          setPage(0)
        },
      }
    )
  }
  const sendOurs = (chosen: ImportItem[]) => {
    if (chosen.some(zeroesListing)) {
      setAsking(chosen)
    } else {
      send(chosen, "ours")
    }
  }

  const columns: Column<ImportItem>[] = [
    {
      key: "product",
      header: t(`${M}.columns.product`),
      fill: true,
      cell: (item) => (
        <div className="flex min-w-0 items-start gap-3">
          <RemoteThumb src={item.image_url} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-medium" title={item.title}>
              {item.title}
            </span>
            <Quantities item={item} />
          </div>
        </div>
      ),
    },
    {
      key: "action",
      header: <span className="sr-only">{t(`${M}.columns.action`)}</span>,
      align: "right",
      cell: (item) => (
        <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:justify-end">
          <Button
            type="button"
            size="sm"
            disabled={busy}
            aria-label={t(`${M}.useMarketplaceFor`, { title: item.title })}
            onClick={() => {
              send([item], "marketplace")
            }}
          >
            {t(`${M}.useMarketplace`)}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            aria-label={t(`${M}.useOursFor`, { title: item.title })}
            onClick={() => {
              sendOurs([item])
            }}
          >
            {t(`${M}.useOurs`)}
          </Button>
        </div>
      ),
    },
  ]

  const pickedItems = [...picked.values()]
  return (
    <DetailDialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      pane
      title={t(`${M}.title`)}
      description={t(`${M}.description`, { name })}
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={busy || selected.size === 0}
            onClick={() => {
              sendOurs(pickedItems)
            }}
          >
            {t(`${M}.useOursSelected`, { count: selected.size })}
          </Button>
          <Button
            type="button"
            disabled={busy || selected.size === 0}
            onClick={() => {
              send(pickedItems, "marketplace")
            }}
          >
            {t(`${M}.useMarketplaceSelected`, { count: selected.size })}
          </Button>
        </div>
      }
    >
      <DialogBody>
        <dl className="grid gap-2 rounded-md border bg-muted/40 px-3 py-2.5 text-[13px]">
          <div>
            <dt className="font-medium">
              {t(`${M}.useMarketplace`)}{" "}
              <span className="font-normal text-muted-foreground">{t(`${M}.recommended`)}</span>
            </dt>
            <dd className="text-muted-foreground">{t(`${M}.useMarketplaceHint`)}</dd>
          </div>
          <div>
            <dt className="font-medium">{t(`${M}.useOurs`)}</dt>
            <dd className="text-muted-foreground">{t(`${M}.useOursHint`)}</dd>
          </div>
        </dl>
        {code === NO_LOCATION ? (
          <Alert variant="destructive" data-testid="stock-no-location">
            <Warehouse aria-hidden="true" />
            <AlertDescription>{t(`${M}.noLocation`, { name })}</AlertDescription>
            <AlertAction>
              <Button asChild size="sm" variant="outline">
                <Link to="/settings/locations">{t(`${M}.openLocations`)}</Link>
              </Button>
            </AlertAction>
          </Alert>
        ) : resolve.isError ? (
          <Alert variant="destructive" data-testid="stock-error">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>
              {code?.startsWith("marketplaces.")
                ? t(serverErrorKey(code), { defaultValue: errorText(t, resolve.error) })
                : errorText(t, resolve.error)}
            </AlertDescription>
          </Alert>
        ) : null}
        {kitCount > 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="stock-kit-note">
            {t(`${M}.kitNote`, { count: kitCount })}
          </p>
        ) : null}
        {items.isError ? (
          <ErrorState text={errorText(t, items.error)} onRetry={() => void items.refetch()} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(item) => item.id}
              loading={!rows}
              stale={items.isPlaceholderData}
              empty={t(`${M}.empty`)}
              {...(writable
                ? {
                    selection: {
                      selected,
                      onChange: (next: Set<string>) => {
                        setPicked((was) => {
                          const kept = new Map<string, ImportItem>()
                          for (const id of next) {
                            const item = was.get(id) ?? rows?.find((row) => row.id === id)
                            if (item) {
                              kept.set(id, item)
                            }
                          }
                          return kept
                        })
                      },
                      rowLabel: (item: ImportItem) => item.title,
                    },
                  }
                : {})}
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
      </DialogBody>
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(next) => {
          if (!next) {
            setAsking(null)
          }
        }}
        destructive
        title={t(`${M}.zeroTitle`)}
        description={t(`${M}.zeroText`, {
          name,
          count: asking?.filter(zeroesListing).length ?? 0,
        })}
        confirmLabel={t(`${M}.zeroConfirm`)}
        onConfirm={() => {
          if (asking) {
            send(asking, "ours")
          }
          setAsking(null)
        }}
      />
    </DetailDialog>
  )
}
