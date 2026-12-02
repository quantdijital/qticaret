import type { AssistantLocale } from "../../assistant/tools"
import type { Text } from "./types"

/**
 * The words a report's codes are shown as (an order's stage, where a
 * shopper came from, a list's empty name): the panel's own words, so a
 * table in the chat reads as the report page does.
 */

const STAGES: Readonly<Record<string, Text>> = {
  awaiting_payment: { tr: "Ödeme bekliyor", en: "Awaiting payment" },
  to_ship: { tr: "Kargolanacak", en: "To ship" },
  shipped: { tr: "Kargoda", en: "Shipped" },
  planned: { tr: "Planlandı", en: "Planned" },
  delivered: { tr: "Teslim edildi", en: "Delivered" },
  canceled: { tr: "İptal", en: "Canceled" },
}

const SOURCES: Readonly<Record<string, Text>> = {
  organic_search: { tr: "Organik arama", en: "Organic search" },
  paid_search: { tr: "Ücretli arama", en: "Paid search" },
  social: { tr: "Sosyal medya", en: "Social" },
  paid_social: { tr: "Ücretli sosyal medya", en: "Paid social" },
  email: { tr: "E-posta", en: "E-mail" },
  referral: { tr: "Başka site", en: "Referral" },
  direct: { tr: "Doğrudan", en: "Direct" },
  unknown: { tr: "Bilinmiyor", en: "Unknown" },
}

export const NAMELESS = {
  category: { tr: "Kategorisiz", en: "Uncategorized" },
  other: { tr: "Diğer", en: "Other" },
  brand: { tr: "Markasız", en: "No brand" },
  code: { tr: "Kodsuz (otomatik)", en: "No code (automatic)" },
  customer: { tr: "Adsız müşteri", en: "Unnamed customer" },
} as const satisfies Record<string, Text>

const wordOf = (words: Readonly<Record<string, Text>>, locale: AssistantLocale, code: unknown) =>
  typeof code === "string" ? (words[code]?.[locale] ?? code) : null

export const stageWord = (locale: AssistantLocale, code: unknown) => wordOf(STAGES, locale, code)
export const sourceWord = (locale: AssistantLocale, code: unknown) => wordOf(SOURCES, locale, code)

/** How much `current` is over `previous`, in percent; null when there is nothing to compare with. */
export function changePercent(current: unknown, previous: unknown): number | null {
  const now = Number(current)
  const before = Number(previous)
  if (!Number.isFinite(now) || !Number.isFinite(before) || before === 0) {
    return null
  }
  return Math.round(((now - before) / Math.abs(before)) * 1000) / 10
}

/** A pair of numbers a report gives for this period and the one before, with the change. */
export function compared(pair: { current: unknown; previous: unknown }) {
  return {
    current: Number(pair.current),
    previous: Number(pair.previous),
    change_percent: changePercent(pair.current, pair.previous),
  }
}

/** A share (0–1) as the percent a cell holds (0–100). */
export const percentOf = (share: unknown): number | null =>
  typeof share === "number" && Number.isFinite(share) ? Math.round(share * 1000) / 10 : null
