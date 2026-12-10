import { ExternalLink, FileText, Truck } from "lucide-react"
import type { LegacyOrderAddressView, LegacyOrderPageView, Translate } from "@qticaret/ui"
import { cn } from "@qticaret/ui/lib/utils"

// An old order's parts (adr/0042 §4): each draws nothing when the record has none of it

export const WELL = "flex flex-col gap-5 rounded-tile gf-pane p-5 sm:p-7"
const INNER = "flex flex-col gap-0.5 rounded-media gf-pane-inner p-4 text-sm"
const OUT = "gf-btn gf-btn--quiet gf-btn--small shrink-0"

/** What was bought: name, options, count and unit price, the line's total beside it. */
export function LegacyLines({ view, t }: { view: LegacyOrderPageView; t: Translate }) {
  if (view.lines.length === 0) {
    return null
  }
  return (
    <section aria-labelledby="eski-urunler" className={WELL}>
      <h2 id="eski-urunler" className="text-title">
        {t("order.lines")}
      </h2>
      <ul className="flex flex-col divide-y divide-rule">
        {view.lines.map((line, index) => (
          <li
            key={`${String(index)}:${line.title}`}
            className="flex items-start gap-4 py-4 first:pt-0 last:pb-0"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
              <span className="text-md leading-snug font-semibold break-words">{line.title}</span>
              {line.variant && <span className="text-text-2">{line.variant}</span>}
              <span className="tabular text-text-2">
                {t("order.quantity", { count: line.quantity })}
                {line.unitPrice && (
                  <> · {t("legacy_order.unit_price", { price: line.unitPrice })}</>
                )}
              </span>
            </div>
            <span className="tabular shrink-0 text-md font-extrabold">{line.total}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The parcels: carrier, number, when it left, and the carrier's page in a new tab. */
export function LegacyParcels({ view, t }: { view: LegacyOrderPageView; t: Translate }) {
  if (view.parcels.length === 0) {
    return null
  }
  return (
    <section aria-labelledby="eski-kargo" className={WELL}>
      <h2 id="eski-kargo" className="text-title">
        {t("legacy_order.parcels")}
      </h2>
      <ul className="flex flex-col gap-3">
        {view.parcels.map((parcel, index) => (
          <li
            key={`${String(index)}:${parcel.number}`}
            className="flex flex-col gap-3 rounded-media gf-pane-inner p-4 sm:flex-row sm:items-center"
          >
            <Truck className="size-6 shrink-0 text-text-2" aria-hidden="true" strokeWidth={1.75} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
              {parcel.carrier && <span className="text-md font-semibold">{parcel.carrier}</span>}
              <span className="tabular break-all">
                {t("order.tracking_number", { number: parcel.number })}
              </span>
              {parcel.shippedAt && (
                <span className="text-text-2">
                  {t("legacy_order.shipped_at", { date: parcel.shippedAt })}
                </span>
              )}
            </div>
            {parcel.url && (
              <a href={parcel.url} target="_blank" rel="noopener noreferrer" className={OUT}>
                {t("order.track")}
                <ExternalLink className="size-4" aria-hidden="true" strokeWidth={2} />
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Refunds, what the shop wrote to the customer, and the customer's own note. */
export function LegacyNotes({ view, t }: { view: LegacyOrderPageView; t: Translate }) {
  return (
    <>
      {view.refunds.length > 0 && (
        <section aria-labelledby="eski-iadeler" className={WELL}>
          <h2 id="eski-iadeler" className="text-title">
            {t("legacy_order.refunds")}
          </h2>
          <ul className="flex flex-col gap-3">
            {view.refunds.map((refund, index) => (
              <li key={String(index)} className={INNER}>
                <span className="tabular text-md font-semibold">{refund.total}</span>
                {refund.at && <span className="text-text-2">{refund.at}</span>}
                {refund.reason && <span className="break-words">{refund.reason}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.notes.length > 0 && (
        <section aria-labelledby="eski-notlar" className={WELL}>
          <h2 id="eski-notlar" className="text-title">
            {t("legacy_order.notes")}
          </h2>
          <ul className="flex flex-col gap-3">
            {view.notes.map((note, index) => (
              <li key={String(index)} className={INNER}>
                {note.at && <span className="text-text-2">{note.at}</span>}
                <span className="break-words whitespace-pre-line">{note.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.customerNote && (
        <section aria-labelledby="eski-siparis-notu" className={WELL}>
          <h2 id="eski-siparis-notu" className="text-title">
            {t("legacy_order.customer_note")}
          </h2>
          <p className="text-md break-words whitespace-pre-line">{view.customerNote}</p>
        </section>
      )}
    </>
  )
}

/** The breakdown, the total heavy under a rule, and what was refunded under it. */
export function LegacyTotals({ view, t }: { view: LegacyOrderPageView; t: Translate }) {
  const row = "flex items-baseline justify-between gap-4"
  return (
    <dl className="flex flex-col gap-3 text-md">
      {view.amounts.map((amount) => (
        <div key={amount.label} className={cn(row, amount.discount && "text-deal")}>
          <dt className={amount.discount ? undefined : "text-text-2"}>{amount.label}</dt>
          <dd className="tabular font-semibold">
            {amount.discount ? "−" : ""}
            {amount.value}
          </dd>
        </div>
      ))}
      <div className={cn(row, view.amounts.length > 0 && "mt-2 border-t border-rule pt-4")}>
        <dt className="font-semibold">{t("checkout.total")}</dt>
        <dd className="tabular text-title font-extrabold">{view.total}</dd>
      </div>
      {view.refunded && (
        <div className={row}>
          <dt className="text-text-2">{t("legacy_order.refunded")}</dt>
          <dd className="tabular font-semibold">−{view.refunded}</dd>
        </div>
      )}
    </dl>
  )
}

export function LegacyAddress({
  title,
  address,
}: {
  title: string
  address: LegacyOrderAddressView | null
}) {
  if (!address) {
    return null
  }
  return (
    <div className={INNER}>
      <h3 className="text-sm font-semibold tracking-normal text-text-2">{title}</h3>
      <address className="flex flex-col gap-0.5 not-italic">
        {address.name && <span className="font-semibold">{address.name}</span>}
        {address.lines.map((line, index) => (
          <span key={`${String(index)}:${line}`} className="break-words">
            {line}
          </span>
        ))}
      </address>
    </div>
  )
}

/** The invoice: its number and date, and its file in a new tab. */
export function LegacyInvoice({ view, t }: { view: LegacyOrderPageView; t: Translate }) {
  const invoice = view.invoice
  if (!invoice) {
    return null
  }
  return (
    <section aria-labelledby="eski-fatura" className={WELL}>
      <h2 id="eski-fatura" className="text-title">
        {t("legacy_order.invoice")}
      </h2>
      {(invoice.number !== null || invoice.at !== null) && (
        <p className="flex flex-col gap-0.5 text-sm">
          {invoice.number && (
            <span className="tabular break-all">
              {t("legacy_order.invoice_number", { number: invoice.number })}
            </span>
          )}
          {invoice.at && (
            <span className="text-text-2">
              {t("legacy_order.invoice_date", { date: invoice.at })}
            </span>
          )}
        </p>
      )}
      {invoice.url && (
        <a
          href={invoice.url}
          target="_blank"
          rel="noopener noreferrer"
          className="gf-link self-start text-md"
        >
          <FileText className="size-4.5 shrink-0" aria-hidden="true" strokeWidth={2} />
          {t("legacy_order.invoice_open")}
          <ExternalLink className="size-4" aria-hidden="true" strokeWidth={2} />
        </a>
      )}
    </section>
  )
}
