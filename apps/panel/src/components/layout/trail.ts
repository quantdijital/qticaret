import { NAV_GROUPS, childFor, itemFor } from "./navigation"

export interface TrailStep {
  /** An i18n key, or the record's own title when `words`. */
  label: string
  /** Where it leads; none for a group (no page of its own) and for the page itself. */
  to?: string | undefined
  /** A group's name: the first to go when the bar is narrow. */
  group?: true
  /** A record's title, already words. */
  words?: true
}

/** A tab title without the section names after it ("Kasım satış özeti · Sohbet" → the first). */
function ownTitle(title: string, sections: string[]): string {
  let own = title
  for (;;) {
    const cut = sections.find((section) => section && own.endsWith(` · ${section}`))
    if (!cut) {
      return own
    }
    own = own.slice(0, own.length - cut.length - 3)
  }
}

/**
 * Where the page is in the menu: group › item › page, a record's own
 * title last when the page gave one ("Sipariş #1042"); without one the
 * trail ends at the record's section. A tab title naming its section after
 * the record ("Kasım satış özeti · Sohbet") ends with the record alone:
 * the trail already names the section (`name` turns a step's key to words).
 */
export function trailFor(
  pathname: string,
  title: string | undefined,
  name: (key: string) => string = (key) => key
): TrailStep[] {
  const item = itemFor(pathname)
  if (!item) {
    return title ? [{ label: title, words: true }] : []
  }
  const group = NAV_GROUPS.find((entry) => entry.items.includes(item))?.key
  const child = childFor(item, pathname)
  // "Tüm siparişler" would say the item again
  const page = child && child.to !== item.to ? child : undefined
  const at = page ?? item
  const steps: TrailStep[] = group ? [{ label: `nav.groups.${group}`, group: true }] : []
  steps.push({ label: item.label, to: item.to })
  if (page) {
    steps.push({ label: page.label, to: page.to })
  }
  const deeper = pathname.replace(/\/$/, "") !== at.to
  const record = title
    ? ownTitle(
        title,
        steps.map((step) => name(step.label))
      )
    : undefined
  if (deeper && record) {
    steps.push({ label: record, words: true })
  }
  // The page itself is no link
  return steps.map((step, index) =>
    index === steps.length - 1 ? { ...step, to: undefined } : step
  )
}
