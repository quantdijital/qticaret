import type { ReactNode } from "react"

// Longer than this, or ending as a sentence ends, a line is prose: a phone leaves it out
const DATA_LINE_MAX = 80

/**
 * A pushed screen's line under the bar: its live line, else its
 * description when that is data (a record's "Bugün 11:02 · Mehmet Kaya"),
 * never prose explaining the screen (the owner, 2026-12-12).
 */
export function phoneLine(meta: ReactNode, description: ReactNode): ReactNode {
  if (meta) {
    return meta
  }
  if (typeof description !== "string") {
    return description
  }
  const text = description.trim()
  return text.length > DATA_LINE_MAX || /[.!?:]$/.test(text) ? null : description
}
