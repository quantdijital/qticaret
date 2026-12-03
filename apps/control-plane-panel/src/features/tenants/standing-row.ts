import type { TFunction } from "i18next"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import type { ShopPart } from "./parts"

/**
 * The shop page's status panel (stage two): each fact in one row, a dot
 * and a word for its state, a quiet line under it, and the tab that holds
 * it. A row whose answer has not come yet says so (`loading`) rather than
 * guessing.
 */
export interface StandingRow {
  key: string
  label: string
  tone: StatusTone
  word: string
  detail: string | null
  part: ShopPart
  loading?: boolean
  /** A plain fact, not a state (the plan): no dot. */
  fact?: boolean
}

export const row = (
  key: string,
  label: string,
  part: ShopPart,
  tone: StatusTone,
  word: string,
  detail: string | null = null
): StandingRow => ({ key, label, part, tone, word, detail })

export const waiting = (t: TFunction, key: string, label: string, part: ShopPart): StandingRow => ({
  ...row(key, label, part, "neutral", t("standing.loading")),
  loading: true,
})

/** What needs a look, worst first: the panel's one sentence ("2 konu dikkat istiyor: …"). */
export function concernsOf(rows: readonly StandingRow[]): StandingRow[] {
  const rank: Partial<Record<StatusTone, number>> = { danger: 0, warning: 1 }
  return rows
    .filter((each) => rank[each.tone] !== undefined)
    .sort((a, b) => (rank[a.tone] ?? 9) - (rank[b.tone] ?? 9))
}

/** Each tone's dot (docs/18 §10: a state is a dot and a word). */
export const STANDING_DOT: Record<StatusTone, string> = {
  danger: "bg-destructive",
  warning: "bg-warning",
  info: "bg-info",
  success: "bg-success",
  neutral: "bg-muted-foreground/45",
}
