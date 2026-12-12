import type { LucideIcon } from "lucide-react"
import type { MouseEvent } from "react"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { ADMIN_UI_NS } from "../i18n"
import { cn } from "../lib/utils"

export interface TabBarItem {
  key: string
  /** Where the tab goes now: its root, or the screen it was left on. */
  href: string
  label: string
  icon: LucideIcon
  /** A count that needs action; none (or 0) draws nothing, over 99 reads "99+". */
  badge?: number | undefined
}

/**
 * The phone's bottom tab bar (spec §3), under 768 px only: up to five
 * tabs, icon over a short label, the current one in the brand colour.
 * Solid with a hairline on top, over the home indicator. A tab is a link
 * (`aria-current="page"` on the current one); `onSelect` gets the tap and
 * navigates in the app (the link stays for a new tab and screen readers);
 * it may do more (the current tab tapped again goes back to
 * its root, then to the top). `hidden`: stepped aside (an action bar, the
 * keyboard). While it stands, the root carries `data-tab-bar` so the page's
 * foot leaves its room (theme/mobile.css). It holds no app data.
 */
export function TabBar({
  items,
  current,
  hidden = false,
  onSelect,
}: {
  items: TabBarItem[]
  current: string | undefined
  hidden?: boolean
  onSelect?: (item: TabBarItem, event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const { t } = useTranslation(ADMIN_UI_NS)
  useEffect(() => {
    const root = document.documentElement
    root.toggleAttribute("data-tab-bar", !hidden)
    return () => {
      root.removeAttribute("data-tab-bar")
    }
  }, [hidden])
  return (
    <nav
      aria-label={t("mobile.tabs")}
      data-slot="tab-bar"
      hidden={hidden}
      className="fixed inset-x-0 bottom-0 z-(--z-chrome) border-t bg-card pr-[var(--sar,0px)] pb-[var(--sab,0px)] pl-[var(--sal,0px)] select-none md:hidden"
    >
      <ul className="flex h-(--tabbar-height)">
        {items.map((item) => {
          const active = item.key === current
          const Icon = item.icon
          const badge = item.badge && item.badge > 0 ? item.badge : undefined
          return (
            <li key={item.key} className="flex min-w-0 flex-1">
              <a
                href={item.href}
                aria-current={active ? "page" : undefined}
                // The tab is named by its label alone; its count is its description, so the name
                // stays "Siparişler" whether a count shows or not
                aria-describedby={badge ? `tab-badge-${item.key}` : undefined}
                onClick={(event) => onSelect?.(item, event)}
                className={cn(
                  "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 pt-1 text-[10.5px] leading-[13px] font-medium outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  active ? "text-foreground" : "text-muted-foreground"
                )}
              >
                <span className="relative">
                  <Icon
                    aria-hidden="true"
                    strokeWidth={active ? 2.1 : 1.6}
                    className={cn("size-[25px]", active && "text-[var(--brand,var(--primary))]")}
                  />
                  {badge ? (
                    <span
                      id={`tab-badge-${item.key}`}
                      aria-hidden="true"
                      className="absolute -top-1 left-[60%] flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[11px] leading-none font-semibold text-destructive-foreground tabular-nums ring-2 ring-card"
                    >
                      {badge > 99 ? "99+" : badge}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full truncate">{item.label}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
