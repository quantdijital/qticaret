import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Avatar, AvatarFallback } from "@qticaret/admin-ui/ui/avatar"
import { formatMoney } from "@qticaret/admin-ui/lib/format"
import type { CustomerListItem, CustomerStats } from "@/features/customers/api/customers"
import { CustomerRowFacts } from "@/features/customers/components/customer-row-facts"
import { customerName, initialsOf } from "@/features/customers/names"

/**
 * A customer on a phone (spec §5): initials, name, how many orders and the
 * last one's day under it; what they spent at the end, a guest marked
 * under it. The name is the link for a keyboard; a tap opens the customer.
 */
export function CustomerMobileRow({
  customer,
  stats,
  currency,
}: {
  customer: CustomerListItem
  /** The page's numbers for them; none while they come or when off. */
  stats: CustomerStats | undefined
  currency: string | undefined
}) {
  const { t } = useTranslation()
  return (
    <>
      <Avatar className="size-9 shrink-0">
        <AvatarFallback className="bg-muted text-xs font-medium">
          {initialsOf(customer)}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          to="/customers/$id"
          params={{ id: customer.id }}
          className="truncate text-[15px] font-medium"
          onClick={(event) => {
            event.stopPropagation()
          }}
        >
          {customerName(customer) ?? t("orders.noName")}
        </Link>
        <span className="truncate text-[13px] text-muted-foreground">
          {stats ? <CustomerRowFacts row={stats} /> : customer.email}
        </span>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {stats && currency && stats.orders > 0 ? (
          <span className="tabular text-[15px] font-medium">
            {formatMoney(stats.spent, currency)}
          </span>
        ) : null}
        {customer.has_account ? null : (
          <StatusBadge tone="neutral">{t("customers.kind.guest")}</StatusBadge>
        )}
      </div>
    </>
  )
}
