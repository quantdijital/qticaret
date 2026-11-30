import type { Translate } from "@qticaret/ui"
import { isLiraForTurkey } from "../cart/market-region"

/**
 * The checkout's word on its currency (docs/24 D1-5), above the summary:
 * on a page abroad, a cart gone to lira for a Turkish address says so
 * (the prices changed from the page's currency); a cart in a foreign
 * currency says customs and the destination's taxes are the buyer's
 * (DAP, §6). A lira cart on a Turkish page says nothing: as before.
 */
export function marketNoticeOf(
  market: { international: boolean },
  cartCurrency: string | null | undefined,
  t: Translate
): string | null {
  if (isLiraForTurkey(market, cartCurrency)) {
    return t("checkout.region_lira_notice")
  }
  const currency = cartCurrency?.toLowerCase()
  return currency && currency !== "try" ? t("checkout.duties_notice") : null
}

/**
 * A foreign-currency cart past micro-export's limits (docs/24 D2-5, the
 * backend's flag): a warning only, the shop may split the shipment. Never
 * on a lira cart.
 */
export function exportLimitNoticeOf(
  exceeded: boolean,
  cartCurrency: string | null | undefined,
  t: Translate
): string | null {
  const currency = cartCurrency?.toLowerCase()
  return exceeded && currency && currency !== "try" ? t("checkout.export_limit_notice") : null
}

/** Two notes in one line, either left out when it says nothing. */
export const joinNotices = (...notes: (string | null | undefined)[]): string | null =>
  notes.filter((note): note is string => Boolean(note)).join(" ") || null
