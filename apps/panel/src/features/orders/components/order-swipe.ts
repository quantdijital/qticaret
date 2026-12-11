import { FileText, Truck } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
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
 * ship, the list's own "Kargoya ver" for one order (its results in the same
 * window), and "Fiş" for its packing slip. Nothing that cannot be undone
 * or refunded; both are on the order's page too.
 */
export function useOrderSwipe(
  onShipped: (results: ShipResult[], order: BoardOrder) => void
): (order: BoardOrder) => SwipeAction[] {
  const { t } = useTranslation()
  const ship = useShipOrders()
  return (order) => [
    ...(canShip(order)
      ? [
          {
            key: "ship",
            label: t("mobile.swipe.ship"),
            icon: Truck,
            tone: "ink" as const,
            onRun: () => {
              hapticLight()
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
}
