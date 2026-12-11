import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { Avatar, AvatarFallback } from "@qticaret/admin-ui/ui/avatar"
import { formatDateTime, formatDay, formatMoney, formatTime } from "@qticaret/admin-ui/lib/format"
import { initials } from "@/components/layout/initials"
import type { BoardOrder } from "@/features/orders/api/orders"
import { StageBadge } from "@/features/orders/components/stage-badge"

/**
 * An order on a phone (spec §5, prototype 02): who ordered with their
 * initials, its number and when under the name, the total and its stage
 * at the end. The number is the row's link for a keyboard; the row opens
 * the order wherever it is tapped.
 */
export function OrderMobileRow({ order }: { order: BoardOrder }) {
  const { t } = useTranslation()
  const name = order.customer.name ?? t("orders.noName")
  return (
    <>
      <Avatar className="size-9 shrink-0">
        <AvatarFallback className="bg-muted text-xs font-medium">{initials(name)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-medium">{name}</span>
        <span className="truncate text-[13px] text-muted-foreground">
          <Link
            to="/orders/$id"
            params={{ id: order.id }}
            className="tabular"
            onClick={(event) => {
              event.stopPropagation()
            }}
          >
            #{order.display_id}
          </Link>
          {" · "}
          <time dateTime={order.created_at} title={formatDateTime(order.created_at)}>
            {formatDay(order.created_at)} {formatTime(order.created_at)}
          </time>
        </span>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="tabular text-[15px] font-medium">
          {formatMoney(order.total, order.currency_code)}
        </span>
        <StageBadge stage={order.stage} />
      </div>
    </>
  )
}
