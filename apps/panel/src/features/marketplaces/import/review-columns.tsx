import type { TFunction } from "i18next"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import type { ImportItem } from "@/features/marketplaces/import/import-api"
import {
  DecisionBadge,
  ItemOutcome,
  RemoteThumb,
} from "@/features/marketplaces/import/import-parts"
import { WarningBadges } from "@/features/marketplaces/import/warning-badges"

const M = "marketplaces.import.review"

/** Whether an item's choice can still be made: its run is open and it is not imported yet. */
export const isDecidable = (item: ImportItem) => item.status !== "done"

/**
 * The review table's columns: the product (picture, title, brand and
 * group key; the title opens its variants), variants, the marketplace's
 * state, the scan's word, what will happen, and "Çöz" on a conflict.
 */
export function reviewColumns(
  t: TFunction,
  {
    writable,
    onOpen,
    onResolve,
  }: {
    writable: boolean
    onOpen: (item: ImportItem) => void
    onResolve: (item: ImportItem) => void
  }
): Column<ImportItem>[] {
  return [
    {
      key: "product",
      header: t(`${M}.columns.product`),
      fill: true,
      cell: (item) => (
        <div className="flex min-w-0 items-center gap-3">
          <RemoteThumb src={item.image_url} />
          <div className="flex min-w-0 flex-col">
            <button
              type="button"
              className="cursor-pointer truncate text-left font-medium hover:text-primary-text hover:underline"
              title={item.title}
              onClick={() => {
                onOpen(item)
              }}
            >
              {item.title || t(`${M}.untitled`)}
            </button>
            <span className="truncate text-xs text-muted-foreground">
              {[item.brand, item.remote_key].filter(Boolean).join(" · ")}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "variants",
      header: t(`${M}.columns.variants`),
      align: "right",
      className: "hidden sm:table-cell",
      cell: (item) => <span className="tabular-nums">{formatCount(item.variant_count)}</span>,
    },
    {
      key: "remote",
      header: t(`${M}.columns.remote`),
      className: "hidden lg:table-cell",
      cell: (item) => (
        <span className="text-sm text-muted-foreground">
          {t(`marketplaces.import.remoteStates.${item.remote_state}`)}
        </span>
      ),
    },
    {
      key: "decision",
      header: t(`${M}.columns.decision`),
      cell: (item) => <DecisionBadge decision={item.decision} />,
    },
    {
      key: "outcome",
      header: t(`${M}.columns.outcome`),
      className: "hidden md:table-cell",
      cell: (item) => (
        <div className="flex max-w-72 flex-col gap-1 text-[13px] leading-5 whitespace-normal">
          <ItemOutcome item={item} />
          <WarningBadges item={item} />
        </div>
      ),
    },
    {
      key: "action",
      header: <span className="sr-only">{t(`${M}.columns.action`)}</span>,
      align: "right",
      cell: (item) =>
        item.decision === "conflict" && isDecidable(item) ? (
          <Button
            type="button"
            size="sm"
            variant={item.action === null ? "default" : "outline"}
            disabled={!writable}
            aria-label={t(`${M}.resolveFor`, { title: item.title })}
            onClick={() => {
              onResolve(item)
            }}
          >
            {item.action === null ? t(`${M}.resolve`) : t(`${M}.change`)}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t(`${M}.detailFor`, { title: item.title })}
            onClick={() => {
              onOpen(item)
            }}
          >
            {t(`${M}.detail`)}
          </Button>
        ),
    },
  ]
}
