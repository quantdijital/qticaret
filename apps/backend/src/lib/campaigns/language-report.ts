/**
 * A campaign's report by recipient language (docs/27 M3): for each
 * language its recipients were fixed in, how many there are and how many
 * were sent, are waiting, failed or were left out (among them those the
 * campaign had no content for). Numbers only.
 */
export interface LanguageCounts {
  locale: string
  targeted: number
  sent: number
  pending: number
  failed: number
  skipped: number
}

export function languageBreakdown(
  rows: readonly { locale: string; status: string; count: number }[]
): LanguageCounts[] {
  const by = new Map<string, LanguageCounts>()
  for (const row of rows) {
    let one = by.get(row.locale)
    if (!one) {
      one = { locale: row.locale, targeted: 0, sent: 0, pending: 0, failed: 0, skipped: 0 }
      by.set(row.locale, one)
    }
    one.targeted += row.count
    if (
      row.status === "sent" ||
      row.status === "pending" ||
      row.status === "failed" ||
      row.status === "skipped"
    ) {
      one[row.status] += row.count
    }
  }
  // Turkish first, then the others in their order
  return [...by.values()].sort((a, b) =>
    a.locale === "tr" ? -1 : b.locale === "tr" ? 1 : a.locale.localeCompare(b.locale)
  )
}
