import type { MedusaContainer } from "@medusajs/framework/types"
import { marketCurrency } from "../../../lib/markets"
import type { InternationalMarket } from "../../../lib/markets"
import type { MessageLocale } from "../../../lib/errors/messages"
import { MESSAGE_LOCALES } from "../../../lib/messaging/locale"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import { internationalMarket } from "../../international/market"

type Container = Pick<MedusaContainer, "resolve">

/** The shop's international market (the "Yurt dışı satış" setting, its region). */
const marketOf = (container: Container): Promise<InternationalMarket> =>
  internationalMarket(container as MedusaContainer)

/**
 * The currency a customer writing in this language shops in (docs/24 §5
 * row 8: the language's URL is the market): Türkiye's lira for Turkish,
 * the international setting's for another language while the shop sells
 * abroad, lira while it does not. Upper case.
 */
export async function marketCurrencyOf(
  container: Container,
  locale: MessageLocale
): Promise<string> {
  return locale === CATALOG_LOCALE ? "TRY" : marketCurrency(locale, await marketOf(container))
}

/**
 * The languages whose market prices in another currency than this one
 * (docs/27 M4 review): a price drop recorded in the shop's currency is
 * not told to a customer who sees prices in another.
 */
export function localesPricedOtherwise(
  currency: string,
  market: InternationalMarket
): MessageLocale[] {
  return MESSAGE_LOCALES.filter(
    (locale) => marketCurrency(locale, market) !== currency.toUpperCase()
  )
}

/** `localesPricedOtherwise` against the shop's market now. */
export async function localesPricedOtherwiseNow(
  container: Container,
  currency: string
): Promise<MessageLocale[]> {
  return localesPricedOtherwise(currency, await marketOf(container))
}
