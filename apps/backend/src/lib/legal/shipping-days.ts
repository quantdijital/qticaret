import type { LegalLocale } from "./format"

/**
 * Working days as the legal texts say them (`{hazırlama_süresi}`,
 * `{kargo_süresi}`): "1–2 iş günü", "2 iş günü" when the range is one
 * day or starts at none, "aynı iş günü" for none at all. Read in a
 * sentence as "… içinde kargoya verilir". An English text (docs/24 E1)
 * reads "1–2 working days", "1 working day", "the same working day".
 */
export function workingDaysText(min: number, max: number, locale: LegalLocale = "tr"): string {
  const en = locale === "en"
  if (max <= 0) {
    return en ? "the same working day" : "aynı iş günü"
  }
  const unit = en ? (max === 1 ? "working day" : "working days") : "iş günü"
  return min === max || min <= 0
    ? `${String(max)} ${unit}`
    : `${String(min)}–${String(max)} ${unit}`
}
