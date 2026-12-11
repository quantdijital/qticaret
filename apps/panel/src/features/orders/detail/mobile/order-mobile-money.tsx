import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  INSET_PRESS_CLASS,
  InsetRow,
  InsetSection,
  InsetValueRow,
} from "@qticaret/admin-ui/patterns/inset-group"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { formatCount, formatMoney } from "@qticaret/admin-ui/lib/format"
import type { OrderDetail, OrderMoney } from "@/features/orders/api/orders"
import type { HostedPayment } from "@/features/orders/api/payments"
import { ProductThumb } from "@/features/products/components/product-thumb"
import { AddonLineDetails } from "../addon-line"
import { GiftLineDetails } from "../gift-line"
import { paymentState } from "../payment-card"

interface Money {
  data?: OrderMoney | undefined
  error: unknown
  refetch: () => unknown
}

/** What was bought (prototype 03 "Ürünler"): picture, name, variant · how many · code, the line's sum. */
export function OrderMobileItems({ order, money }: { order: OrderDetail; money: Money }) {
  const { t } = useTranslation()
  const sum = (amount: string | number | null | undefined) =>
    formatMoney(amount ?? 0, order.currency_code)
  return (
    <InsetSection title={t("mobile.order.items")}>
      {order.items.map((item) => {
        const line = money.data?.lines.find((each) => each.id === item.id)
        const row = (
          <InsetRow
            className="min-h-[4.5rem]"
            leading={<ProductThumb src={item.thumbnail} className="size-[52px] rounded-lg" />}
            title={item.title}
            subtitle={[
              item.subtitle,
              t("mobile.order.units", { count: item.quantity, units: formatCount(item.quantity) }),
              item.variant_sku,
            ]
              .filter(Boolean)
              .join(" · ")}
            end={
              <>
                {sum(line?.net ?? item.total)}
                {line && Number(line.discount) > 0 ? (
                  <span className="text-sm font-normal text-muted-foreground">
                    {t("orders.detail.lineDiscount", { amount: sum(line.discount) })}
                  </span>
                ) : null}
                {line?.returned ? (
                  <span className="text-sm font-normal text-muted-foreground">
                    {t("orders.detail.returnedUnits", { count: line.returned })}
                  </span>
                ) : null}
              </>
            }
          />
        )
        return (
          <div key={item.id}>
            {item.product_id ? (
              <Link
                to="/products/$id"
                params={{ id: item.product_id }}
                className={INSET_PRESS_CLASS}
              >
                {row}
              </Link>
            ) : (
              row
            )}
            {/* A gift's message, an add-on's choices: under the line, as on the wide screen */}
            <div className="pr-4 pl-[5.25rem] empty:hidden [&>*]:pb-2">
              <GiftLineDetails metadata={item.metadata} />
              <AddonLineDetails metadata={item.metadata} currency={order.currency_code} />
            </div>
          </div>
        )
      })}
    </InsetSection>
  )
}

/**
 * The money (prototype 03 "Ödeme"): items, shipping, discount, KDV, the
 * total; then how it stands with the payment, the provider, the card, and
 * what a refund can still return. The invoice (`invoice`) under it.
 */
export function OrderMobilePayment({
  order,
  money,
  hosted,
  invoice,
}: {
  order: OrderDetail
  money: Money
  hosted: HostedPayment | undefined
  invoice: ReactNode
}) {
  const { t } = useTranslation()
  const shares = money.data
  const sum = (amount: string | number | null | undefined) =>
    formatMoney(amount ?? 0, order.currency_code)
  const discount = shares?.discount ?? order.discount_total
  const shipping = shares?.shipping.gross ?? order.original_shipping_total
  const state = paymentState(order, shares)
  const provider = order.payment_collections[0]?.payments?.[0]?.provider_id
  return (
    <>
      <InsetSection
        title={t("orders.detail.payment")}
        action={<StatusBadge tone={state.tone}>{t(`orders.payment.${state.key}`)}</StatusBadge>}
      >
        <InsetValueRow
          label={t("orders.detail.subtotal")}
          value={sum(shares?.items.gross ?? order.original_item_total)}
        />
        <InsetValueRow
          label={t("orders.detail.shipping")}
          value={Number(shipping) > 0 ? sum(shipping) : t("mobile.order.freeShipping")}
          muted={Number(shipping) === 0}
        />
        {Number(discount) > 0 ? (
          <InsetValueRow label={t("orders.detail.discount")} value={`−${sum(discount)}`} />
        ) : null}
        <InsetValueRow label={t("orders.detail.tax")} value={sum(order.tax_total)} muted />
        <InsetValueRow
          label={t("orders.detail.total")}
          value={sum(shares?.net ?? order.total)}
          strong
        />
      </InsetSection>
      <InsetSection>
        {provider ? (
          <InsetValueRow
            label={t("orders.detail.provider")}
            value={t(`orders.providers.${provider}`, {
              defaultValue: provider.replace(/^pp_/, ""),
            })}
            muted
          />
        ) : null}
        {hosted?.card_last4 ? (
          <InsetValueRow
            label={t("orders.detail.card")}
            value={`${hosted.card_brand ?? ""} •••• ${hosted.card_last4}`.trim()}
            muted
          />
        ) : null}
        {hosted?.installments && hosted.installments > 1 ? (
          <InsetValueRow
            label={t("orders.detail.installments")}
            value={t("orders.detail.installmentCount", { count: hosted.installments })}
            muted
          />
        ) : null}
        <InsetValueRow label={t("orders.detail.captured")} value={sum(state.captured)} muted />
        {state.refunded > 0 ? (
          <InsetValueRow label={t("orders.detail.refunded")} value={sum(state.refunded)} muted />
        ) : null}
        {shares && Number(shares.paid) > 0 ? (
          <InsetValueRow
            label={t("orders.detail.refundable")}
            value={sum(shares.refundable)}
            muted
          />
        ) : null}
        {hosted?.fraud_status === 0 || hosted?.fraud_status === -1 ? (
          <InsetValueRow
            label={t("orders.detail.fraud")}
            value={t(
              `orders.detail.fraudStatus.${hosted.fraud_status === 0 ? "review" : "refused"}`
            )}
          />
        ) : null}
      </InsetSection>
      {money.error ? (
        <ErrorState text={t("orders.detail.moneyFailed")} onRetry={() => void money.refetch()} />
      ) : null}
      <InsetSection title={t("mobile.order.invoice")}>
        <div className="p-4">{invoice}</div>
      </InsetSection>
    </>
  )
}
