import { FileText, Truck } from "lucide-react"
import type { ReactNode } from "react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import type { SwipeAction } from "@qticaret/admin-ui/patterns/mobile-row"
import type { BoardOrder } from "@/features/orders/api/orders"
import { useShipOrders } from "@/features/orders/api/shipping"
import type { ShipResult } from "@/features/orders/api/shipping"
import { openPrint } from "@/features/orders/print/open-print"
import { hapticLight, hapticSuccess } from "@/lib/app/haptics"
import { errorText } from "@/lib/errors"

/** Whether an order waits to be handed to its carrier, as the bulk bar counts it. */
export const canShip = (order: BoardOrder) =>
  order.stage === "to_ship" && order.shipping?.status !== "created"

/**
 * A phone row's swipe on Siparişler (spec §5): "Kargola" for an order to
 * ship and "Fiş" for its packing slip; both are on the order's page too.
 * Handing an order to its carrier opens a real shipment and cannot be
 * taken back, so the swipe only asks (a bottom sheet with the order, its
 * customer, carrier and parcel); "Kargoya ver" there runs the list's own
 * one-order shipping, its results in the same window. `sheet` is drawn
 * once by the list.
 */
export function useOrderSwipe(onShipped: (results: ShipResult[], order: BoardOrder) => void): {
  swipe: (order: BoardOrder) => SwipeAction[]
  sheet: ReactNode
} {
  const { t } = useTranslation()
  const ship = useShipOrders()
  const [asking, setAsking] = useState<BoardOrder | null>(null)
  const confirm = (order: BoardOrder) => {
    ship.mutate(
      { orderIds: [order.id], notify: true },
      {
        onSuccess: (results) => {
          if (results.some((result) => result.ok)) {
            hapticSuccess()
          }
          onShipped(results, order)
        },
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  }
  const swipe = (order: BoardOrder): SwipeAction[] => [
    ...(canShip(order)
      ? [
          {
            key: "ship",
            label: t("mobile.swipe.ship"),
            icon: Truck,
            tone: "ink" as const,
            onRun: () => {
              hapticLight()
              setAsking(order)
            },
          },
        ]
      : []),
    {
      key: "slip",
      label: t("mobile.swipe.slip"),
      icon: FileText,
      tone: "muted" as const,
      onRun: () => {
        hapticLight()
        openPrint("slip", [order.id])
      },
    },
  ]
  const facts = asking
    ? [
        [t("mobile.swipe.customer"), asking.customer.name ?? t("orders.noName")],
        [t("mobile.swipe.carrier"), asking.delivery?.name ?? "—"],
        [t("mobile.swipe.parcels"), t("mobile.swipe.parcelsValue", { count: asking.items })],
      ]
    : []
  const sheet = (
    <ConfirmDialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) {
          setAsking(null)
        }
      }}
      title={t("mobile.swipe.shipTitle", { number: asking?.display_id ?? "" })}
      description={t("mobile.swipe.shipText")}
      confirmLabel={t("orders.actions.ship")}
      onConfirm={() => {
        if (asking) {
          confirm(asking)
        }
        setAsking(null)
      }}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </ConfirmDialog>
  )
  return { swipe, sheet }
}
