import { Loader2, Truck } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@qticaret/admin-ui/ui/dialog"
import type { OrderDetail } from "@/features/orders/api/orders"
import { ProductThumb } from "@/features/products/components/product-thumb"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { ShipTrackingFields } from "./ship-tracking"
import { trackingOf } from "./tracking"
import type { ShipTracking, TrackingFields } from "./tracking"

type Lines = { id: string; quantity: number }[]

/**
 * What goes: the packed parcel (handed over whole), and lines for a new
 * parcel (`items`; none: all that is left, when nothing is packed).
 */
export interface ShipParcels {
  packed: boolean
  items?: Lines | undefined
}

interface ShipDialogProps {
  order: OrderDetail
  /** The packed parcel's lines, or what is left to pack. */
  items: Lines
  /** Beside a packed parcel, the lines no parcel holds yet: they may go too (adr/0054 addendum). */
  rest?: Lines | undefined
  /** A parcel already packed goes whole: its lines cannot be changed. */
  packed: boolean
  /**
   * BirFatura's cargo module makes the shop's labels (adr/0072 Ek
   * 2026-11-26): no carrier label here, the tracking typed by hand.
   */
  birfatura?: boolean | undefined
  /** A marketplace package (T-P7a) goes whole: no counts to change. */
  wholeOnly?: boolean | undefined
  open: boolean
  busy: boolean
  onOpenChange: (open: boolean) => void
  /** `tracking` for the shop's own parcel. */
  onConfirm: (notify: boolean, parcels: ShipParcels, tracking?: ShipTracking) => void
}

export type { ShipTracking }

// A finger's room on a phone (docs/18 §9: 44 px); the desktop keeps its sizes
const ROW = "flex min-h-9 cursor-pointer items-center gap-2.5 text-sm max-md:min-h-11"

/**
 * "Kargoya ver": what goes in the parcel (all that is left, or fewer of
 * each line for an order in several parcels), and whether the customer
 * hears of it. A packed parcel goes whole, and the lines beside it in a
 * parcel of their own, together or one after the other. With a carrier
 * the parcel's label is bought (adr/0031).
 */
export function ShipDialog({
  order,
  items,
  rest = [],
  packed,
  birfatura = false,
  wholeOnly = false,
  open,
  busy,
  onOpenChange,
  onConfirm,
}: ShipDialogProps) {
  const { t } = useTranslation()
  const [notify, setNotify] = useState(true)
  const [withPacked, setWithPacked] = useState(true)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [typed, setTyped] = useState<TrackingFields>({ carrier: "", number: "", url: "" })
  const { tracking, problem } = trackingOf(typed.carrier, typed.number, typed.url)
  const byId = new Map(order.items.map((item) => [item.id, item]))
  const countOf = (id: string, left: number) =>
    wholeOnly ? left : Math.min(Math.max(counts[id] ?? left, 0), left)
  // The lines a new parcel may take: what is left, or what lies beside the packed parcel
  const openLines = packed ? rest : items
  const chosen = openLines
    .map(({ id, quantity }) => ({ id, quantity: countOf(id, quantity) }))
    .filter((item) => item.quantity > 0)
  const whole =
    chosen.length === openLines.length &&
    chosen.every((item, index) => item.quantity === openLines[index]?.quantity)
  const parcels: ShipParcels = packed
    ? {
        packed: withPacked || rest.length === 0 || wholeOnly,
        ...(chosen.length > 0 ? { items: chosen } : {}),
      }
    : { packed: false, ...(whole ? {} : { items: chosen }) }
  const nothing = packed ? !parcels.packed && chosen.length === 0 : chosen.length === 0

  const line = (id: string, quantity: number, editable: boolean) => {
    const item = byId.get(id)
    return (
      <li key={id} className="flex min-h-12 items-center gap-3 px-3 py-1.5">
        <ProductThumb src={item?.thumbnail} className="size-9" />
        <span className="flex min-w-0 flex-1 flex-col">
          {/* A long name takes two lines on a phone, one on a wider screen */}
          <span className="line-clamp-2 text-sm font-medium break-words sm:line-clamp-none sm:truncate">
            {item?.title}
          </span>
          {item?.subtitle ? (
            <span className="truncate text-xs text-muted-foreground">{item.subtitle}</span>
          ) : null}
        </span>
        {editable ? (
          <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
            <NumberField
              plain
              size="compact"
              min={0}
              max={quantity}
              aria-label={t("orders.ship.quantityOf", { name: item?.title ?? "" })}
              className="w-24 max-md:h-11"
              value={countOf(id, quantity)}
              onChange={(event) => {
                setCounts({ ...counts, [id]: Number(event.target.value) || 0 })
              }}
            />
            <span className="tabular-nums">/ {formatCount(quantity)}</span>
          </span>
        ) : (
          <span className="text-sm tabular-nums">× {formatCount(quantity)}</span>
        )}
      </li>
    )
  }
  const list = "relative flex flex-col divide-y rounded-md border"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pane>
        <DialogHeader>
          <DialogTitle>{t("orders.ship.title", { number: order.display_id })}</DialogTitle>
          <DialogDescription>{t("orders.ship.description")}</DialogDescription>
        </DialogHeader>
        <DialogBody list>
          {birfatura ? (
            <p className="text-[13px] text-muted-foreground" data-testid="ship-birfatura">
              {t("orders.ship.birfatura")}
            </p>
          ) : null}
          {wholeOnly ? (
            <p className="text-[13px] text-muted-foreground" data-testid="ship-whole-only">
              {t("orders.ship.wholeOnly")}
            </p>
          ) : null}
          {packed && rest.length > 0 && !wholeOnly ? (
            <label className={`${ROW} font-medium`}>
              <Checkbox
                checked={withPacked}
                onCheckedChange={(checked) => {
                  setWithPacked(checked === true)
                }}
              />
              {t("orders.ship.packedParcel")}
            </label>
          ) : null}
          <ul className={list}>
            {items.map(({ id, quantity }) => line(id, quantity, !packed && !wholeOnly))}
          </ul>
          {packed && rest.length > 0 ? (
            <>
              <p className="text-sm font-medium">{t("orders.ship.restTitle")}</p>
              <ul className={list}>
                {rest.map(({ id, quantity }) => line(id, quantity, !wholeOnly))}
              </ul>
            </>
          ) : null}
          <ShipTrackingFields
            value={typed}
            problem={problem}
            open={birfatura}
            onChange={setTyped}
          />
          <label className={ROW}>
            <Checkbox
              checked={notify}
              onCheckedChange={(checked) => {
                setNotify(checked === true)
              }}
            />
            {t("orders.ship.notify")}
          </label>
        </DialogBody>
        {/* Stacked on a phone, each button a finger's height */}
        <DialogFooter className="max-sm:[&>button]:h-11">
          <Button
            variant="cancel"
            disabled={busy}
            onClick={() => {
              onOpenChange(false)
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button
            disabled={busy || nothing || problem !== null}
            onClick={() => {
              onConfirm(notify, parcels, tracking)
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Truck />}
            {t("orders.actions.ship")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
