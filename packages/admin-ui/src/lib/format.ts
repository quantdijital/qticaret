const LOCALE = "tr-TR"
// Dashboard buckets are days in Turkey (backend lib/dashboard/period.ts)
const TIME_ZONE = "Europe/Istanbul"

/** A Medusa amount ("1250.80" or 1250.8) as money, in the shop's locale. */
export function formatMoney(amount: string | number, currencyCode: string): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: currencyCode.toUpperCase(),
  }).format(Number(amount))
}

/** A currency's sign beside a money field: ₺ for TRY, € for EUR. */
export function currencySymbol(currencyCode: string): string {
  return (
    new Intl.NumberFormat(LOCALE, { style: "currency", currency: currencyCode.toUpperCase() })
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? currencyCode.toUpperCase()
  )
}

/** Money for axes and tight spots: ₺12,5 B. */
export function formatCompactMoney(amount: string | number, currencyCode: string): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: currencyCode.toUpperCase(),
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number(amount))
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value)
}

export function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 }).format(
    value
  )
}

/** A ratio (0.124) as a percentage: %12,4. */
export function formatPercent(ratio: number): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "percent",
    maximumFractionDigits: ratio < 0.1 ? 1 : 0,
  }).format(ratio)
}

export function formatDate(value: string | Date): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: TIME_ZONE }).format(
    new Date(value)
  )
}

export function formatDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat(LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: TIME_ZONE,
  }).format(new Date(value))
}

/** The page's date line: 26 Ekim 2026 Pazartesi. */
export function formatLongDate(value: string | Date): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "full", timeZone: TIME_ZONE }).format(
    new Date(value)
  )
}

/** A chart bucket: the hour for today, the day otherwise. */
export function formatBucket(value: string, granularity: "hour" | "day"): string {
  const options: Intl.DateTimeFormatOptions =
    granularity === "hour"
      ? { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE }
      : { day: "numeric", month: "short", timeZone: TIME_ZONE }
  return new Intl.DateTimeFormat(LOCALE, options).format(new Date(value))
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
]

/** How long ago: 5 dakika önce, 3 saat önce, dün; a date past a week. */
export function formatRelative(value: string | Date, now: Date = new Date()): string {
  const elapsed = now.getTime() - new Date(value).getTime()
  if (elapsed >= 7 * 86_400_000) {
    return formatDate(value)
  }
  const format = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" })
  for (const [unit, size] of UNITS) {
    if (elapsed >= size) {
      return format.format(-Math.floor(elapsed / size), unit)
    }
  }
  return format.format(0, "minute")
}

/** A Turkish number as people write it (+90 216 555 12 34); any other stays as stored. */
export function formatPhone(value: string): string {
  const match = /^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(value)
  return match ? `+90 ${match.slice(1).join(" ")}` : value
}

const dayKey = (value: string | Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date(value))

/**
 * A day as a list's heading reads it, in Turkey's days: Bugün, Dün, the
 * weekday within the week, else the date (the year only when not this one).
 */
export function formatDay(value: string | Date, now: Date = new Date()): string {
  const days = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(value))) / 86_400_000)
  if (days === 0 || days === 1) {
    const word = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" }).format(-days, "day")
    return word.charAt(0).toLocaleUpperCase(LOCALE) + word.slice(1)
  }
  const options: Intl.DateTimeFormatOptions =
    days > 1 && days < 7
      ? { weekday: "long", timeZone: TIME_ZONE }
      : dayKey(value).slice(0, 4) === dayKey(now).slice(0, 4)
        ? { day: "numeric", month: "long", timeZone: TIME_ZONE }
        : { day: "numeric", month: "long", year: "numeric", timeZone: TIME_ZONE }
  return new Intl.DateTimeFormat(LOCALE, options).format(new Date(value))
}

/** The time of day, in Turkey: 12:31. */
export function formatTime(value: string | Date): string {
  return new Intl.DateTimeFormat(LOCALE, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(new Date(value))
}
