import { intlTag } from "./lib/locale"
import { ROUTE_DEFAULT_LOCALE } from "./routes"
import type { RouteLocale } from "./routes"

/** The currency every price is in until phase D1 (docs/24 §5 karar 8): Turkish lira. */
export const DEFAULT_MONEY_CURRENCY = "TRY"

/**
 * The currency a set of words prices in (`Translate.currency`, the URL's
 * market, docs/24 D1-5), upper case; Turkish lira when it does not say.
 */
export const currencyOf = (words?: { readonly currency?: string } | null): string =>
  (words?.currency ?? DEFAULT_MONEY_CURRENCY).toUpperCase()

const LIRA = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const WHOLE = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 })

const formats = new Map<string, Intl.NumberFormat>()

function currencyFormat(locale: RouteLocale, currency: string, whole: boolean): Intl.NumberFormat {
  const key = `${locale}|${currency}|${whole ? 0 : 2}`
  let format = formats.get(key)
  if (!format) {
    format = new Intl.NumberFormat(intlTag(locale), {
      style: "currency",
      currency,
      // "₺1,250.00", not "TRY 1,250.00"
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    })
    formats.set(key, format)
  }
  return format
}

const amountOf = (amount: number | string): number => {
  const value = typeof amount === "string" ? Number(amount) : amount
  return Number.isFinite(value) ? value : 0
}

/**
 * An amount in a language and a currency (docs/24 B-3). Turkish lira in
 * Turkish is "1.250,00 TL" (docs/13 §3 writes prices so): Turkish digit
 * groups, two decimals and the TL sign after, byte for byte what it always
 * was. Any other pair is `Intl`'s ("₺1,250.00" in English). Amounts are
 * the currency's main unit (adr/0010); the price display's strings
 * ("80.00") are read as numbers.
 */
export function formatMoney(
  amount: number | string,
  locale: RouteLocale = ROUTE_DEFAULT_LOCALE,
  currency: string = DEFAULT_MONEY_CURRENCY
): string {
  const value = amountOf(amount)
  if (locale === "tr" && currency.toUpperCase() === DEFAULT_MONEY_CURRENCY) {
    return `${LIRA.format(value)} TL`
  }
  return currencyFormat(locale, currency.toUpperCase(), false).format(value)
}

/** A rounded amount (a price filter's bounds): "1.110 TL" in Turkish lira, no decimals. */
export function formatWholeMoney(
  amount: number,
  locale: RouteLocale = ROUTE_DEFAULT_LOCALE,
  currency: string = DEFAULT_MONEY_CURRENCY
): string {
  const value = Number.isFinite(amount) ? amount : 0
  if (locale === "tr" && currency.toUpperCase() === DEFAULT_MONEY_CURRENCY) {
    return `${WHOLE.format(value)} TL`
  }
  return currencyFormat(locale, currency.toUpperCase(), true).format(value)
}

/** "1.250,00 TL": `formatMoney` in Turkish lira (the backend and the panel write so too). */
export const formatLira = (amount: number | string): string => formatMoney(amount)

/** "1.110 TL": `formatWholeMoney` in Turkish lira. */
export const formatWholeLira = (amount: number): string => formatWholeMoney(amount)
