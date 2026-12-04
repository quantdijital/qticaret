/**
 * An old order's amounts as the read routes answer them (adr/0042 §4):
 * exact and in one stable form. The database's bigNumber gives back its raw
 * value without trailing zeros ("2599.8"), the stored detail as the old shop
 * wrote it ("2599.80", "-50"); both are answered with the currency's
 * decimals ("2599.80", "-50.00"), more only when the amount has more
 * significant ones ("0.125" stays). Never through a float: nothing is lost.
 */

const PLAIN = /^(-?)(\d+)(?:\.(\d+))?$/

/** The currency's minor-unit decimals (TRY, EUR, USD: 2; JPY: 0); 2 for one Intl does not know. */
export function currencyDigits(currencyCode: unknown): number {
  if (typeof currencyCode !== "string" || !/^[a-z]{3}$/i.test(currencyCode)) {
    return 2
  }
  try {
    return (
      new Intl.NumberFormat("en", {
        style: "currency",
        currency: currencyCode.toUpperCase(),
      }).resolvedOptions().minimumFractionDigits ?? 2
    )
  } catch {
    return 2
  }
}

/**
 * Decimal text in its canonical form: at least `digits` decimals, trailing
 * zeros beyond them dropped, leading zeros of the whole part dropped. Text
 * that is not a plain decimal (an exponent) is returned as it is: exact
 * still, if not canonical.
 */
export function canonicalAmount(text: string, digits = 2): string {
  const match = PLAIN.exec(text.trim())
  if (!match) {
    return text
  }
  const [, sign = "", whole = "0", fraction = ""] = match
  const significant = fraction.replace(/0+$/, "")
  const decimals = significant.padEnd(digits, "0")
  const integer = whole.replace(/^0+(?=\d)/, "")
  const zero = /^0*$/.test(integer + decimals)
  return `${zero ? "" : sign}${integer}${decimals === "" ? "" : `.${decimals}`}`
}

/** A raw value or a number as decimal text; null for anything else. */
function decimalText(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") {
    return value
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value)
  }
  return null
}

/**
 * A bigNumber column of a row as canonical text: its raw value first (exact),
 * else the number. Null for a missing one.
 */
export function amountText(
  row: Record<string, unknown>,
  column: string,
  digits = 2
): string | null {
  const raw = row[`raw_${column}`] as { value?: unknown } | null | undefined
  const text = decimalText(raw?.value) ?? decimalText(row[column])
  return text === null ? null : canonicalAmount(text, digits)
}
