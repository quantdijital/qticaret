import type { ReactNode } from "react"
import { PageColumn, PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import type { OrderDetail, OrderMoney, OrderState } from "@/features/orders/api/orders"
import type { HostedPayment } from "@/features/orders/api/payments"
import { BookingCancelCard } from "./booking-cancel-card"
import { CustomerHistoryCard } from "./customer-history-card"
import { CustomerNoteCard } from "./customer-note"
import { InvoiceSection } from "./invoice-card"
import { ItemsCard } from "./items-card"
import { MarketplacePackageCard } from "./marketplace-package-card"
import { NotesCard } from "./notes-card"
import { OriginCard } from "./origin-card"
import { PaymentCard } from "./payment-card"
import { CustomerCard } from "./people-cards"

interface CardsProps {
  order: OrderDetail
  state: OrderState
  money: { data?: OrderMoney | undefined; error: unknown; refetch: () => unknown }
  hosted: HostedPayment | undefined
  /** A phone: one column in the order the work goes (adr/0094 §8). */
  phone: boolean
}

/**
 * The order's cards (docs/06 "Detay sayfası düzeni"): what was bought,
 * the money and the invoice in the main column, the customer with the
 * address, their history, where the order came from and the team's notes
 * beside them. On a phone they stand in one column in the order the work
 * goes: what to pack, where it goes, how it was paid, then the rest; the
 * column is built in that order, so a screen reader reads it so too.
 */
export function OrderDetailCards({ order, state, money, hosted, phone }: CardsProps) {
  const cards: Record<string, ReactNode> = {
    items: <ItemsCard key="items" order={order} {...(money.data ? { money: money.data } : {})} />,
    booking: <BookingCancelCard key="booking" orderId={order.id} />,
    payment: (
      <PaymentCard
        key="payment"
        order={order}
        {...(money.data ? { money: money.data } : {})}
        {...(money.error ? { moneyError: { onRetry: () => void money.refetch() } } : {})}
        hosted={hosted}
        invoice={<InvoiceSection orderId={order.id} orderNumber={order.display_id} />}
      />
    ),
    // T-P7a: a marketplace order's package on the marketplace: its deadline runs
    marketplace: (
      <MarketplacePackageCard
        key="marketplace"
        orderId={order.id}
        titles={Object.fromEntries(order.items.map((item) => [item.id, item.title]))}
      />
    ),
    customer: <CustomerCard key="customer" order={order} editable={state.cancelable} />,
    // The shopper's own words at checkout, read before packing
    note: <CustomerNoteCard key="note" metadata={order.metadata} />,
    history: <CustomerHistoryCard key="history" customerId={order.customer?.id} />,
    origin: <OriginCard key="origin" orderId={order.id} />,
    // Last: the column's last card grows, and the note box sits at its foot
    notes: <NotesCard key="notes" orderId={order.id} />,
  }
  const pick = (keys: string[]) => keys.map((key) => cards[key])

  if (phone) {
    return (
      <div className="flex min-w-0 flex-col gap-[var(--grid-gap)]">
        {pick([
          "items",
          "note",
          "customer",
          "payment",
          "marketplace",
          "booking",
          "history",
          "origin",
          "notes",
        ])}
      </div>
    )
  }
  return (
    <PageGrid>
      <PageColumn span={8}>{pick(["items", "booking", "payment"])}</PageColumn>
      <PageColumn span={4}>
        {pick(["marketplace", "customer", "note", "history", "origin", "notes"])}
      </PageColumn>
    </PageGrid>
  )
}
