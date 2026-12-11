import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { INSET_PRESS_CLASS, InsetRow, InsetSection } from "@qticaret/admin-ui/patterns/inset-group"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { customerStatsQuery } from "@/features/customers/api/customers"
import type { OrderDetail } from "@/features/orders/api/orders"
import { customerNoteOf } from "@/features/orders/customer-note"
import { AddressSections } from "../address-sections"
import type { AddressKind } from "../address-form"
import { EmailForm } from "../email-form"
import { trackingOf } from "../progress-card"

const VERB = "shrink-0 text-base font-normal text-brand-text"

/**
 * Who ordered (prototype 03 "Müşteri"): their name and how many orders
 * they have given, opening their page; their phone with "Ara", their
 * e-mail with "E-posta" (changed in place while the order is open); the
 * note they left at checkout.
 */
export function OrderMobileCustomer({ order, buyer }: { order: OrderDetail; buyer: string }) {
  const { t } = useTranslation()
  const [editingEmail, setEditingEmail] = useState(false)
  const customer = order.customer
  const stats = useQuery(customerStatsQuery(customer?.id ? [customer.id] : [])).data?.stats[0]
  const phone = customer?.phone ?? order.shipping_address?.phone
  const email = order.email ?? customer?.email
  const note = customerNoteOf(order.metadata)
  const name = buyer || t("orders.noName")
  const orders = stats
    ? t("mobile.order.customerOrders", {
        count: stats.orders,
        orders: formatCount(stats.orders),
      })
    : undefined
  return (
    <InsetSection title={t("orders.detail.customer")}>
      {customer?.id ? (
        <Link to="/customers/$id" params={{ id: customer.id }} className={INSET_PRESS_CLASS}>
          <InsetRow title={name} subtitle={orders} chevron />
        </Link>
      ) : (
        <InsetRow title={name} />
      )}
      {phone ? (
        <InsetRow>
          <span className="min-w-0 flex-1 truncate text-base tabular-nums">{phone}</span>
          <a href={`tel:${phone}`} className={VERB}>
            {t("mobile.order.call")}
          </a>
        </InsetRow>
      ) : null}
      {editingEmail ? (
        <div className="p-4">
          <EmailForm
            orderId={order.id}
            email={email ?? ""}
            onClose={() => {
              setEditingEmail(false)
            }}
          />
        </div>
      ) : email ? (
        <InsetRow>
          <a href={`mailto:${email}`} className="min-w-0 flex-1 truncate text-base">
            {email}
          </a>
          {order.status !== "canceled" ? (
            <button
              type="button"
              className={VERB}
              aria-label={t("orders.address.editEmail")}
              onClick={() => {
                setEditingEmail(true)
              }}
            >
              {t("orders.address.edit")}
            </button>
          ) : null}
        </InsetRow>
      ) : null}
      {note ? (
        <div className="flex flex-col gap-0.5 px-4 py-3">
          <span className="text-sm text-muted-foreground">{t("orders.customerNote.title")}</span>
          <p className="text-base break-words whitespace-pre-wrap">{note}</p>
        </div>
      ) : null}
    </InsetSection>
  )
}

/**
 * Where it goes and where the invoice is made out to (prototype 03
 * "Adres"), each changed in place under the wide screen's rules, then the
 * shipping way and the carriers' tracking numbers.
 */
export function OrderMobileDelivery({
  order,
  editable,
}: {
  order: OrderDetail
  editable: boolean
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<AddressKind | null>(null)
  const method = order.shipping_methods[0]?.name
  const tracking = trackingOf(order)
  return (
    <>
      <InsetSection title={t("mobile.order.address")}>
        {/* The wide screen's address parts, drawn bare inside the group */}
        <div className="p-4 [&>div]:border-t-0 [&>div]:pt-0 [&_p]:text-base">
          <AddressSections
            order={order}
            shippingEditable={editable}
            editing={editing}
            onEditing={setEditing}
          />
        </div>
      </InsetSection>
      {method || tracking.length > 0 ? (
        <InsetSection title={t("orders.detail.shipping")}>
          {method ? <InsetRow title={<span className="font-normal">{method}</span>} /> : null}
          {tracking.map((each) => (
            <InsetRow key={each.number}>
              <span className="min-w-0 flex-1 truncate text-base tabular-nums">{each.number}</span>
              {each.url ? (
                <a href={each.url} target="_blank" rel="noopener noreferrer" className={VERB}>
                  {t("mobile.order.track")}
                </a>
              ) : null}
            </InsetRow>
          ))}
        </InsetSection>
      ) : null}
    </>
  )
}
