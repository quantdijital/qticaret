import { Archive, ChevronRight } from "lucide-react"
import type { AccountLegacyOrderView, AccountLegacyOrdersView, Translate } from "@qticaret/ui"

/**
 * One order from the shop's previous site as a quiet row, the whole row
 * its link: an archive mark in place of the photos, the number, when and
 * how many, the total heavy, its status in words.
 */
function LegacyOrderRow({ order, t }: { order: AccountLegacyOrderView; t: Translate }) {
  return (
    <li>
      <a
        href={order.path}
        className="group flex items-center gap-4 rounded-tile gf-pane p-4 no-underline transition-colors duration-(--dur-micro) hover:bg-paper-3 sm:p-5"
      >
        <span className="flex size-14 shrink-0 items-center justify-center rounded-inner bg-paper-3 max-sm:hidden">
          <Archive className="size-6 text-text-2" aria-hidden="true" strokeWidth={1.75} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-md font-extrabold break-words">
            {t("legacy_order.title", { number: order.number })}
          </span>
          <span className="text-sm text-text-2">
            {order.placedAt}, {t("order.quantity", { count: order.itemCount })}
          </span>
          {order.status && (
            <span className="self-start rounded-pill gf-shape bg-field px-2.5 py-1 text-xs font-semibold">
              {order.status}
            </span>
          )}
        </span>
        <span className="tabular shrink-0 text-md font-extrabold">{order.total}</span>
        <ChevronRight
          className="size-5 shrink-0 text-text-3 max-sm:hidden"
          aria-hidden="true"
          strokeWidth={1.75}
        />
      </a>
    </li>
  )
}

/**
 * The orders from the shop's previous site, under the current ones: a
 * heading, a line saying where they come from, the rows, and a plain link
 * for more (no script). Nothing when there are none.
 */
export function LegacyOrders({
  legacy,
  t,
}: {
  legacy: AccountLegacyOrdersView | null | undefined
  t: Translate
}) {
  if (!legacy || legacy.orders.length === 0) {
    return null
  }
  return (
    <section aria-labelledby="eski-siparisler" className="flex scroll-mt-40 flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h2 id="eski-siparisler" className="text-title">
          {t("legacy_order.section_title")}
        </h2>
        <p className="max-w-[60ch] text-md text-text-2">{t("legacy_order.section_text")}</p>
      </header>
      <ul className="flex flex-col gap-3">
        {legacy.orders.map((order) => (
          <LegacyOrderRow key={order.path} order={order} t={t} />
        ))}
      </ul>
      {legacy.more && (
        <div className="flex flex-col items-center gap-3">
          <p className="text-sm text-text-3">
            {t("legacy_order.shown", { shown: legacy.orders.length, count: legacy.count })}
          </p>
          <a href={legacy.more} className="gf-btn gf-btn--quiet">
            {t("legacy_order.show_more")}
          </a>
        </div>
      )}
    </section>
  )
}
