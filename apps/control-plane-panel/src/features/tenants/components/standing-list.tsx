import { Link } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { STANDING_DOT as DOT } from "@/features/tenants/standing-row"
import type { StandingRow } from "@/features/tenants/standing-row"

const WORD: Record<StatusTone, string> = {
  danger: "text-destructive",
  warning: "text-warning-text",
  info: "text-info-text",
  success: "text-foreground",
  neutral: "text-foreground",
}

/**
 * The status panel's rows (docs/18 §10: status = dot + word): the fact's
 * name, its state as a dot and a word, a quiet line under it, the whole
 * row a link to the tab that holds it. In a narrow column (the panel's
 * right card at 1024 px, a phone) the name goes over the state.
 */
export function StandingList({ shopId, rows }: { shopId: string; rows: readonly StandingRow[] }) {
  return (
    <ul className="@container -mx-5 flex flex-col">
      {rows.map((each) => (
        <li key={each.key} className="border-t first:border-t-0">
          <Link
            to="/tenants/$id"
            params={{ id: shopId }}
            search={{ part: each.part }}
            data-tone={each.tone}
            className="group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 px-5 py-2.5 transition-colors outline-none hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @[23rem]:grid-cols-[8.5rem_minmax(0,1fr)_auto]"
          >
            <span className="col-span-2 text-xs leading-5 text-muted-foreground @[23rem]:col-span-1 @[23rem]:text-[13px]">
              {each.label}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn("size-2 shrink-0 rounded-full", each.fact ? "" : DOT[each.tone])}
                />
                <span
                  className={cn(
                    "truncate text-sm leading-5 font-medium tabular-nums",
                    WORD[each.tone],
                    each.loading && "font-normal text-muted-foreground"
                  )}
                >
                  {each.word}
                </span>
              </span>
              {each.detail ? (
                <span className="pl-4 text-xs leading-5 text-muted-foreground">{each.detail}</span>
              ) : null}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="mt-0.5 size-4 text-muted-foreground/60 transition-colors group-hover:text-foreground"
            />
          </Link>
        </li>
      ))}
    </ul>
  )
}
