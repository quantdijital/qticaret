import { useTranslation } from "react-i18next"
import { MobileSummary, StepStrip } from "@qticaret/admin-ui/patterns/inset-group"
import type { StepState } from "@qticaret/admin-ui/patterns/inset-group"
import { formatCount, formatMoney, formatRelative } from "@qticaret/admin-ui/lib/format"
import type { Lifecycle } from "@/features/dashboard/api/overview"
import type { OrderDetail } from "@/features/orders/api/orders"
import { StageBadge } from "@/features/orders/components/stage-badge"
import { milestones } from "@/features/orders/order-math"
import type { ReactNode } from "react"

const STEPS = ["paid", "packed", "shipped", "delivered"] as const

/**
 * The order's four steps from its real state: paid (taken, or held and
 * sendable), packed (a parcel made), shipped, delivered. The first not
 * reached is the current one; a cancelled order has none.
 */
export function orderSteps(
  order: OrderDetail,
  stage: Lifecycle
): { key: (typeof STEPS)[number]; state: StepState }[] {
  const when = milestones(order, stage)
  const parcels = (order.fulfillments ?? []).filter((row) => !row.canceled_at)
  const reached = {
    paid: Boolean(when.paid),
    packed: parcels.length > 0 || Boolean(when.shipped),
    shipped: Boolean(when.shipped),
    delivered: Boolean(when.delivered),
  }
  const current = stage === "canceled" ? -1 : STEPS.findIndex((key) => !reached[key])
  return STEPS.map((key, index) => ({
    key,
    state: reached[key] ? "done" : index === current ? "current" : "todo",
  }))
}

/**
 * The order's head on a phone (prototype 03): its stage and when it was
 * placed, the total large, who · how they paid · how many items, and its
 * steps. `badges` are the stage's companions (stock short, payment link).
 */
export function OrderMobileSummary({
  order,
  stage,
  total,
  buyer,
  badges,
}: {
  order: OrderDetail
  stage: Lifecycle
  total: string | number
  buyer: string
  badges?: ReactNode
}) {
  const { t } = useTranslation()
  const provider = order.payment_collections[0]?.payments?.[0]?.provider_id
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0)
  const line = [
    buyer,
    provider
      ? t(`orders.providers.${provider}`, { defaultValue: provider.replace(/^pp_/, "") })
      : null,
    t("dashboard.recent.itemsCount", { count: units, formattedCount: formatCount(units) }),
  ]
    .filter(Boolean)
    .join(" · ")
  return (
    <MobileSummary
      status={
        <>
          <StageBadge stage={stage} />
          {badges}
        </>
      }
      time={
        <time dateTime={String(order.created_at)}>{formatRelative(String(order.created_at))}</time>
      }
      value={formatMoney(total, order.currency_code)}
      line={line}
    >
      <StepStrip
        label={t("mobile.order.stepsLabel")}
        steps={orderSteps(order, stage).map((step) => ({
          ...step,
          label: t(`mobile.order.steps.${step.key}`),
        }))}
      />
    </MobileSummary>
  )
}
