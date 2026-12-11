import type { ReactNode } from "react"
import type { OrderDetail, OrderMoney, OrderState } from "@/features/orders/api/orders"
import type { HostedPayment } from "@/features/orders/api/payments"
import { BookingCancelCard } from "../booking-cancel-card"
import { InvoiceSection } from "../invoice-card"
import { MarketplacePackageCard } from "../marketplace-package-card"
import { NotesCard } from "../notes-card"
import { OriginCard } from "../origin-card"
import { OrderMobileItems, OrderMobilePayment } from "./order-mobile-money"
import { OrderMobileCustomer, OrderMobileDelivery } from "./order-mobile-people"

/**
 * The order's body on a phone (prototype 03), in the order the work goes:
 * what to pack, the money and the invoice, who ordered, where it goes and
 * how; then the marketplace's package, a dated booking, where the order
 * came from and the team's notes, as on the wide screen. Grouped sections
 * on the grey ground, no titled cards.
 */
export function OrderMobileSections({
  order,
  state,
  money,
  hosted,
  buyer,
}: {
  order: OrderDetail
  state: OrderState
  money: { data?: OrderMoney | undefined; error: unknown; refetch: () => unknown }
  hosted: HostedPayment | undefined
  buyer: string
}): ReactNode {
  return (
    <div data-testid="order-mobile" className="flex min-w-0 flex-col gap-[22px]">
      <OrderMobileItems order={order} money={money} />
      <MarketplacePackageCard
        orderId={order.id}
        titles={Object.fromEntries(order.items.map((item) => [item.id, item.title]))}
      />
      <BookingCancelCard orderId={order.id} />
      <OrderMobilePayment
        order={order}
        money={money}
        hosted={hosted}
        invoice={<InvoiceSection orderId={order.id} orderNumber={order.display_id} />}
      />
      <OrderMobileCustomer order={order} buyer={buyer} />
      <OrderMobileDelivery order={order} editable={state.cancelable} />
      <OriginCard orderId={order.id} />
      <NotesCard orderId={order.id} />
    </div>
  )
}
