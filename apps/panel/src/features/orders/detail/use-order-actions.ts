import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { useMarkDelivered, useShipOrder } from "@/features/orders/api/orders"
import { orderMarketplaceQuery } from "@/features/orders/api/marketplace-packages"
import { useCapturePayment } from "@/features/orders/api/payments"
import type { OrderDetail, OrderMoney, OrderState } from "@/features/orders/api/orders"
import { errorText } from "@/lib/errors"
import { orderActionRules } from "./order-action-rules"
import { useReturnOpenable } from "./use-return-openable"

export type OrderDialog =
  "ship" | "deliver" | "cancel" | "capture" | "refund" | "chargeback" | "edit" | "return" | null

export interface OrderActionsInput {
  order: OrderDetail
  state: OrderState
  money?: OrderMoney | undefined
  /** Paid in a provider's test mode: no real money, so it is not shipped (adr/0027). */
  testPaid?: boolean
}

/**
 * The order's actions as the page's header and the phone's bar both draw
 * them: the rules, the dialog open now, and the requests behind them.
 */
export function useOrderActions({ order, state, money, testPaid = false }: OrderActionsInput) {
  const { t } = useTranslation()
  const [dialog, setDialog] = useState<OrderDialog>(null)
  const ship = useShipOrder(order.id)
  // T-P7a: a marketplace package goes whole (the server refuses a part, 409)
  const marketplace = useQuery(orderMarketplaceQuery(order.id))
  const deliver = useMarkDelivered(order.id)
  const capture = useCapturePayment()
  // F12.3: a request opened for the shopper who called, by the shopper's own rules
  const { openable, returnable } = useReturnOpenable(order.id)
  const rules = orderActionRules({ state, money, testPaid, openable })

  const done = (message: string) => () => {
    setDialog(null)
    toast.success(t(message))
  }
  const failed = (failure: unknown) => {
    toast.error(errorText(t, failure))
  }
  const close = (open: boolean) => {
    if (!open) {
      setDialog(null)
    }
  }

  return {
    order,
    state,
    money,
    rules,
    dialog,
    setDialog,
    close,
    done,
    failed,
    ship,
    deliver,
    capture,
    returnable,
    wholeOnly: (marketplace.data ?? null) !== null,
  }
}

export type OrderActionsModel = ReturnType<typeof useOrderActions>
