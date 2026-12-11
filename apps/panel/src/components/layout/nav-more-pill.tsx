import { ArrowDown } from "lucide-react"
import type { RefObject } from "react"
import { useTranslation } from "react-i18next"
import { useBelow } from "./nav-below"

/**
 * "↓ 6 aşağı" (the owner, 2026-12-11): the menu shows no scrollbar, so a
 * small pill at its foot says how many lines are out of sight; a click
 * scrolls down a screenful, and it leaves at the end of the menu.
 */
export function NavMorePill({ box }: { box: RefObject<HTMLElement | null> }) {
  const { t } = useTranslation()
  const below = useBelow(box)
  if (below === 0) {
    return null
  }
  return (
    // A fade under it, so the pill never sits on a half-hidden label
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center bg-linear-to-t from-sidebar from-40% to-transparent pt-6 pb-2">
      <button
        type="button"
        data-slot="nav-more"
        onClick={() => {
          const element = box.current
          element?.scrollBy({ top: element.clientHeight * 0.75, behavior: "smooth" })
        }}
        aria-label={t("nav.moreBelowLabel", { count: below })}
        className="pointer-events-auto inline-flex h-6 items-center gap-1 rounded-full border border-sidebar-border bg-sidebar px-2 text-[11px] font-medium text-sidebar-muted-foreground shadow-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      >
        <ArrowDown className="size-3" aria-hidden="true" />
        <span className="group-data-[collapsible=icon]:hidden">
          {t("nav.moreBelow", { count: below })}
        </span>
        <span className="hidden group-data-[collapsible=icon]:inline">{below}</span>
      </button>
    </div>
  )
}
