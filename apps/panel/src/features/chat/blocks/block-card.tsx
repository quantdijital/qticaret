import type { ReactNode } from "react"
import { cn } from "@qticaret/admin-ui/lib/utils"

interface BlockCardProps {
  title: string
  /** Small buttons at the title's end ("Tabloyu göster", "CSV indir"). */
  actions?: ReactNode
  /** The body runs to the card's edges (a table): the title gets its own padded row. */
  flush?: boolean
  children: ReactNode
}

/**
 * A chart's or a table's frame in a reply: one border, one padding and
 * the title with its actions on the same row, so the blocks of an answer
 * line up the same way whatever they hold.
 */
export function BlockCard({ title, actions, flush = false, children }: BlockCardProps) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col rounded-lg border bg-card",
        flush ? "overflow-hidden" : "gap-4 p-3 sm:p-4"
      )}
    >
      <div className={cn("flex items-start gap-2", flush && "border-b px-3 py-2")}>
        <h3 className="min-w-0 flex-1 text-sm leading-6 font-semibold text-pretty">{title}</h3>
        {actions ? <div className="-mr-1.5 flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </section>
  )
}
