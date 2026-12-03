import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { DetailDialog } from "@qticaret/admin-ui/patterns/detail-dialog"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import type { ImportItem, ImportItemVariant } from "@/features/marketplaces/import/import-api"
import {
  DecisionBadge,
  ItemOutcome,
  RemoteThumb,
} from "@/features/marketplaces/import/import-parts"
import { WarningList } from "@/features/marketplaces/import/warning-badges"
import { formatLira } from "@/features/marketplaces/price-rule"

const M = "marketplaces.import.item"

/** A variant's options in one line ("Beden: M · Renk: Siyah"). */
const optionsText = (variant: ImportItemVariant) =>
  Object.entries(variant.options)
    .map(([name, value]) => `${name}: ${value}`)
    .join(" · ")

function MatchCell({ variant }: { variant: ImportItemVariant }) {
  const { t } = useTranslation()
  if (variant.already_linked) {
    return <span className="text-muted-foreground">{t(`${M}.alreadyLinked`)}</span>
  }
  if (!variant.match) {
    return <span className="text-muted-foreground">{t(`${M}.noMatch`)}</span>
  }
  return (
    <Link
      to="/products/$id"
      params={{ id: variant.match.product_id }}
      className="text-primary-text underline-offset-4 hover:underline"
    >
      {t(`${M}.matchedBy.${variant.match.by}`)}
    </Link>
  )
}

/**
 * An item as the marketplace has it: its group key, brand, category,
 * state and pictures, then each variant (barcode, stock code, options,
 * price, stock, VAT) and which of our products it matched and how.
 */
export function ItemDialog({ item, onClose }: { item: ImportItem | null; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <DetailDialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      size="xl"
      pane
      title={item?.title ?? ""}
      description={item ? `${item.brand ?? ""}${item.brand ? " · " : ""}${item.remote_key}` : ""}
    >
      {item ? (
        <DialogBody>
          <div className="flex flex-wrap items-start gap-4">
            <RemoteThumb src={item.image_url} className="size-20" />
            <dl className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">{t(`${M}.decision`)}</dt>
              <dd>
                <DecisionBadge decision={item.decision} />
              </dd>
              <dt className="text-muted-foreground">{t(`${M}.outcome`)}</dt>
              <dd>
                <ItemOutcome item={item} />
              </dd>
              <dt className="text-muted-foreground">{t(`${M}.remoteState`)}</dt>
              <dd>{t(`marketplaces.import.remoteStates.${item.remote_state}`)}</dd>
              <dt className="text-muted-foreground">{t(`${M}.category`)}</dt>
              <dd className="break-words">{item.category_path ?? "—"}</dd>
              <dt className="text-muted-foreground">{t(`${M}.images`)}</dt>
              <dd>{formatCount(item.image_count)}</dd>
              {item.product_id ? (
                <>
                  <dt className="text-muted-foreground">{t(`${M}.ourProduct`)}</dt>
                  <dd>
                    <Link
                      to="/products/$id"
                      params={{ id: item.product_id }}
                      className="text-primary-text underline-offset-4 hover:underline"
                    >
                      {t(`${M}.openProduct`)}
                    </Link>
                  </dd>
                </>
              ) : null}
            </dl>
          </div>
          <WarningList item={item} />
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-[40rem] text-[13px]">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t(`${M}.columns.barcode`)}</th>
                  <th className="px-3 py-2 font-medium">{t(`${M}.columns.stockCode`)}</th>
                  <th className="px-3 py-2 font-medium">{t(`${M}.columns.options`)}</th>
                  <th className="px-3 py-2 text-right font-medium">{t(`${M}.columns.price`)}</th>
                  <th className="px-3 py-2 text-right font-medium">{t(`${M}.columns.stock`)}</th>
                  <th className="px-3 py-2 font-medium">{t(`${M}.columns.match`)}</th>
                </tr>
              </thead>
              <tbody>
                {item.variants.map((variant, index) => (
                  <tr
                    key={`${variant.barcode ?? ""}-${variant.stock_code ?? ""}-${String(index)}`}
                    className="border-t"
                  >
                    <td className="px-3 py-2 font-mono">{variant.barcode ?? "—"}</td>
                    <td className="px-3 py-2 font-mono">{variant.stock_code ?? "—"}</td>
                    <td className="px-3 py-2">{optionsText(variant) || "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {variant.sale_price === null ? "—" : formatLira(variant.sale_price)}
                      {variant.list_price !== null &&
                      variant.sale_price !== null &&
                      variant.list_price > variant.sale_price ? (
                        <span className="ml-1 text-muted-foreground line-through">
                          {formatLira(variant.list_price)}
                        </span>
                      ) : null}
                      {variant.vat_rate !== null ? (
                        <span className="block text-xs text-muted-foreground">
                          {t(`${M}.vat`, { rate: variant.vat_rate })}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCount(variant.quantity)}
                      {variant.our_quantity !== undefined &&
                      variant.our_quantity !== null &&
                      variant.our_quantity !== variant.quantity ? (
                        <span className="block text-xs text-warning-text">
                          {t(`${M}.ourStock`, { count: variant.our_quantity })}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <MatchCell variant={variant} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DialogBody>
      ) : null}
    </DetailDialog>
  )
}
