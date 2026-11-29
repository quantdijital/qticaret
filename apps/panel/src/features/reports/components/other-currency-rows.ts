/** A currency's orders beside the lira numbers; amounts are decimal strings in that currency. */
export interface OtherCurrencyRow {
  currency_code: string
  orders: number
  sales: string
  /** The finance report's VAT and net collected, when it has them. */
  tax?: string
  net?: string
}

const total = (amounts: readonly string[]) =>
  amounts.reduce((sum, amount) => sum + Number(amount), 0).toFixed(2)

/** The finance report's parts as rows: sales and VAT from the VAT table, net from collections. */
export function financeCurrencyRows(
  parts: readonly {
    currency_code: string
    orders: number
    vat: { tax: string; gross: string }[]
    payments: { net: string }[]
  }[]
): OtherCurrencyRow[] {
  return parts.map((part) => ({
    currency_code: part.currency_code,
    orders: part.orders,
    sales: total(part.vat.map((row) => row.gross)),
    tax: total(part.vat.map((row) => row.tax)),
    net: total(part.payments.map((row) => row.net)),
  }))
}
