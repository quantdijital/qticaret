/**
 * A payment's currency as the card providers take it (docs/24 §3 D1-4).
 * Lira is the Turkish market's (`/`); any other currency is the
 * international market's (`/en`), whose hosted page speaks English and
 * offers no installments (Turkish banks' installments are a lira
 * product; iyzico takes none in another currency). The amount itself is
 * never read here: it is the cart's, computed on the server (golden rule 5).
 */

export const LIRA = "try"

/** Whether a Medusa currency code is lira (`try`, any case). */
export const isLira = (currencyCode: string | null | undefined): boolean =>
  (currencyCode ?? "").toLowerCase() === LIRA

/** The language of the provider's hosted page: English for a foreign-currency (international) cart. */
export const paymentPageLanguage = (currencyCode: string): "tr" | "en" =>
  isLira(currencyCode) ? "tr" : "en"

export interface InstallmentChoice {
  enabled: boolean
  /** 0: as many as the account allows. */
  max: number
}

/** The shop's installment choice for a payment in this currency: none in a foreign currency. */
export const installmentsFor = (
  currencyCode: string,
  shop: InstallmentChoice
): InstallmentChoice => (isLira(currencyCode) ? shop : { enabled: false, max: 0 })

/** The currencies each provider takes (PayTR: dev.paytr.com; iyzico: its API's `currency`), Medusa's codes. */
export const PROVIDER_CURRENCIES = {
  paytr: ["try", "usd", "eur", "gbp", "rub"],
  iyzico: ["try", "usd", "eur", "gbp", "nok", "chf"],
} as const satisfies Record<string, readonly string[]>

/** Whether a provider takes the currency; a cart in one it does not is refused before any call. */
export const providerTakes = (
  provider: keyof typeof PROVIDER_CURRENCIES,
  currencyCode: string
): boolean =>
  (PROVIDER_CURRENCIES[provider] as readonly string[]).includes(currencyCode.toLowerCase())
