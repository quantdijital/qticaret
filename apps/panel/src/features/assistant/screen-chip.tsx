import { useNavigate } from "@tanstack/react-router"
import { ArrowUpRight } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PANEL_MAP, trailOf } from "@/features/panel-map/map"
import type { PanelScreen } from "@/features/panel-map/map"
import { cn } from "@qticaret/admin-ui/lib/utils"

const BY_KEY: ReadonlyMap<string, PanelScreen> = new Map(
  PANEL_MAP.map((screen) => [screen.key, screen])
)

/**
 * A "Götür" chip (adr/0079 §7, §9): a screen of the panel's map by its
 * key, named by its trail and opened with the panel's own router. The
 * address is built here from the map, never taken from a reply; a key the
 * map lacks draws nothing.
 */
export function ScreenChip({ screenKey, className }: { screenKey: string; className?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const screen = BY_KEY.get(screenKey)
  if (!screen) {
    return null
  }
  const name = [...trailOf(screen), screen].map((each) => t(each.label)).join(" › ")
  return (
    <button
      type="button"
      aria-label={t("ai.assistant.go", { name })}
      onClick={() => {
        void navigate({
          to: screen.path,
          ...(screen.search ? { search: screen.search } : {}),
        })
      }}
      className={cn(
        "mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background py-0.5 pr-2.5 pl-2 align-baseline text-[13px] leading-5 font-medium text-foreground",
        "transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className
      )}
    >
      <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{name}</span>
    </button>
  )
}
