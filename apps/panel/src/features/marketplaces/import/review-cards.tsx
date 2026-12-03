import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { ImportRunCounts } from "@/features/marketplaces/import/import-api"

const M = "marketplaces.import.review"

const REVIEW_CARDS = ["create", "link", "conflict", "skip"] as const
export type ReviewCard = (typeof REVIEW_CARDS)[number]
/** The list's narrowing: a card, the conflicts still waiting, or all. */
export type ReviewFilter = ReviewCard | "waiting" | "all"

const TONES: Readonly<Record<ReviewCard, string>> = {
  create: "bg-info",
  link: "bg-success",
  conflict: "bg-warning",
  skip: "bg-muted-foreground/35",
}

/** Items the seller set to skip beyond the scan's own skips (the card counts the scan's). */
export const chosenSkips = (counts: ImportRunCounts): number =>
  Math.max(0, (counts.by_action?.skip ?? counts.skip) - counts.skip)

/**
 * The scan's four counts as cards that narrow the list: Yeni ürün, Zaten
 * var (bağlanacak), Çakışma (with how many still wait), Atlanacak. The
 * chosen one is ringed; choosing it again shows all.
 */
export function ReviewCards({
  counts,
  value,
  onChange,
}: {
  counts: ImportRunCounts
  value: ReviewFilter
  onChange: (next: ReviewFilter) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {REVIEW_CARDS.map((card) => {
        const on = value === card || (card === "conflict" && value === "waiting")
        return (
          <button
            key={card}
            type="button"
            aria-pressed={on}
            data-testid={`import-card-${card}`}
            onClick={() => {
              onChange(value === card ? "all" : card)
            }}
            className={cn(
              "flex min-w-0 cursor-pointer flex-col gap-1 rounded-lg border bg-card px-4 py-3 text-left shadow-card transition-colors hover:border-primary/60 hover:bg-accent/40",
              on && "border-primary ring-4 ring-primary/15"
            )}
          >
            <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <span
                aria-hidden="true"
                className={cn("size-2 shrink-0 rounded-full", TONES[card])}
              />
              {t(`${M}.cards.${card}`)}
            </span>
            <span className="text-2xl leading-8 font-semibold tabular-nums">
              {formatCount(counts[card])}
            </span>
            <span className="text-xs leading-4 text-muted-foreground">
              {card === "conflict" && counts.unresolved > 0
                ? t(`${M}.cards.waiting`, { count: counts.unresolved })
                : card === "skip" && chosenSkips(counts) > 0
                  ? t(`${M}.cards.skipChosen`, { count: chosenSkips(counts) })
                  : t(`${M}.cards.${card}Hint`)}
            </span>
          </button>
        )
      })}
    </div>
  )
}
