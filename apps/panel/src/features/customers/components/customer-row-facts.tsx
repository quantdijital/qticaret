import { useTranslation } from "react-i18next"
import { formatCount, formatDate } from "@qticaret/admin-ui/lib/format"
import type { CustomerStats } from "@/features/customers/api/customers"

/** A phone's line under the customer (adr/0094 §8): how many orders and the last one's day. */
export function CustomerRowFacts({ row }: { row: CustomerStats | undefined }) {
  const { t } = useTranslation()
  if (!row) {
    return null
  }
  if (row.orders === 0 || !row.last_order_at) {
    return <span className="truncate">{t("customers.rowFacts.none")}</span>
  }
  return (
    <span className="truncate tabular-nums">
      {t("customers.rowFacts.orders", {
        count: row.orders,
        formatted: formatCount(row.orders),
        date: formatDate(row.last_order_at),
      })}
    </span>
  )
}
