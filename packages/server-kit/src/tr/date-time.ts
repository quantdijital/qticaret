/** "03.12.2026 14:35": a moment as people in Türkiye read it (Europe/Istanbul), for e-mails. */
export const istanbulDateTime = (at: number): string =>
  new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
    hour12: false,
  })
    .format(new Date(at))
    .replace(",", "")
