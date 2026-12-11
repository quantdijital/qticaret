/**
 * The phone's notification list by day (spec §6: chronological lists are
 * grouped by day): "today", "yesterday", then each earlier day by its
 * date, newest first, the order the alerts came in kept inside a day.
 * Days are Turkey's, as every date the panel shows. Pure, so it is
 * tested on its own.
 */

const DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

/** A moment's day in Turkey as YYYY-MM-DD. */
export const dayOf = (value: string | Date): string => DAY.format(new Date(value))

export type DayLabel = "today" | "yesterday" | { date: string }

export interface DayGroup<T> {
  key: string
  label: DayLabel
  items: T[]
}

export function groupByDay<T extends { created_at: string }>(
  items: readonly T[],
  now: Date = new Date()
): DayGroup<T>[] {
  const today = dayOf(now)
  const yesterday = dayOf(new Date(now.getTime() - 86_400_000))
  const groups = new Map<string, DayGroup<T>>()
  for (const item of items) {
    const key = dayOf(item.created_at)
    let group = groups.get(key)
    if (!group) {
      const label: DayLabel =
        key === today ? "today" : key === yesterday ? "yesterday" : { date: item.created_at }
      group = { key, label, items: [] }
      groups.set(key, group)
    }
    group.items.push(item)
  }
  return [...groups.values()].sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0))
}
