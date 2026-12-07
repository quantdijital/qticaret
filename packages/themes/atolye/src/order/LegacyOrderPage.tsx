import { Archive, ChevronLeft } from "lucide-react"
import type { LegacyOrderPageView, Translate } from "@qticaret/ui"
import { Container } from "../parts/Container"
import {
  LegacyAddress,
  LegacyInvoice,
  LegacyLines,
  LegacyNotes,
  LegacyParcels,
  LegacyTotals,
  WELL,
} from "./LegacyOrderParts"

/** Payment and shipping method, when paid and completed, as terms; nothing when none was kept. */
function Facts({ view }: { view: LegacyOrderPageView }) {
  if (view.facts.length === 0) {
    return null
  }
  return (
    <dl className="flex flex-col gap-3 text-sm">
      {view.facts.map((fact) => (
        <div key={fact.label} className="flex flex-col gap-0.5">
          <dt className="text-text-2">{fact.label}</dt>
          <dd className="font-semibold break-words">{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * An order from the shop's previous site (`/hesap/siparisler/onceki/{id}`,
 * adr/0042 §4), read only: the way back to the orders, the number, date
 * and status, a line saying it is an archive record; then what was bought,
 * the parcels, refunds and notes; beside it from 1024 px the totals, the
 * order's details and addresses, and the invoice. Nothing to do here: no
 * return, reorder or invoice request. A short-form record shows only what
 * it kept, no empty boxes.
 */
export function LegacyOrderPage({ view, t }: { view: LegacyOrderPageView; t: Translate }) {
  const hasDetails = view.facts.length > 0 || view.billing !== null || view.shipping !== null
  return (
    <Container className="flex flex-col gap-3 pt-4 lg:gap-6 lg:pt-10">
      <header className="flex flex-col gap-2">
        <a
          href={view.backPath}
          className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-text-2 hover:text-text"
        >
          <ChevronLeft className="size-4" aria-hidden="true" strokeWidth={2} />
          {t("account.orders")}
        </a>
        <h1 className="break-words">{t("legacy_order.title", { number: view.number })}</h1>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-md text-text-2">
          {view.placedAt && <span>{view.placedAt}</span>}
          {view.status && (
            <span className="rounded-pill gf-shape bg-field px-2.5 py-1 text-xs font-semibold text-text">
              {view.status}
            </span>
          )}
        </p>
      </header>
      <p className="flex items-start gap-3 rounded-tile bg-highlight-soft p-5 text-md sm:p-7">
        <Archive className="mt-0.5 size-5 shrink-0" aria-hidden="true" strokeWidth={1.75} />
        <span className="flex flex-col gap-1">
          <strong className="font-semibold">{t("legacy_order.archive")}</strong>
          <span>{t("legacy_order.archive_text")}</span>
        </span>
      </p>
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:gap-6">
        <div className="flex min-w-0 flex-col gap-3 lg:gap-6">
          <LegacyLines view={view} t={t} />
          <LegacyParcels view={view} t={t} />
          <LegacyNotes view={view} t={t} />
        </div>
        <aside className="flex flex-col gap-3 lg:sticky lg:top-44 lg:gap-6">
          <section aria-labelledby="eski-ozet" className={WELL}>
            <h2 id="eski-ozet" className="text-title">
              {t("order.summary")}
            </h2>
            <LegacyTotals view={view} t={t} />
          </section>
          {hasDetails && (
            <section aria-labelledby="eski-bilgiler" className={WELL}>
              <h2 id="eski-bilgiler" className="text-title">
                {t("legacy_order.details")}
              </h2>
              <Facts view={view} />
              <LegacyAddress title={t("legacy_order.shipping_address")} address={view.shipping} />
              <LegacyAddress title={t("legacy_order.billing_address")} address={view.billing} />
            </section>
          )}
          <LegacyInvoice view={view} t={t} />
        </aside>
      </div>
    </Container>
  )
}
