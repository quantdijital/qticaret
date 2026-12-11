import { Link } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Popover, PopoverAnchor, PopoverContent } from "@qticaret/admin-ui/ui/popover"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { NavItem } from "./nav-item"
import { useHoldPeek } from "./use-peek"

// A pointer crossing the icons opens nothing; one resting on an icon opens its card at once
const OPEN_MS = 60
// Time to cross the gap from the icon to its card
const CLOSE_MS = 160

/** Whether the focus came by keyboard: a click never opens the card on focus alone. */
function byKeyboard(element: Element): boolean {
  try {
    return element.matches(":focus-visible")
  } catch {
    return document.documentElement.dataset["input"] === "keyboard"
  }
}

/**
 * The folded menu's card for an item with pages (the owner, 2026-12-11):
 * pointing at the icon, or reaching it by keyboard, opens a card beside it
 * with the item's name and its pages. Arrow right enters it, arrow up and
 * down walk it, Escape or arrow left go back to the icon. The icon itself
 * still opens the item's own list.
 */
export function NavFlyout({
  item,
  pages,
  activeChild,
  keepsSearch = () => false,
  onPick,
  trigger,
}: {
  item: NavItem
  /** Its pages the person may open. */
  pages: NavItem[]
  activeChild: string | undefined
  /** Whether a page's link keeps the address's search (a report's period). */
  keepsSearch?: (page: NavItem) => boolean
  onPick: () => void
  /** The icon's link, one element: the card's pointer and key handlers are put on it. */
  trigger: ReactNode
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  useHoldPeek(open)
  const timer = useRef<number | undefined>(undefined)
  const anchor = useRef<HTMLDivElement | null>(null)
  const card = useRef<HTMLDivElement | null>(null)
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
    },
    []
  )
  const later = (next: boolean) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(
      () => {
        setOpen(next)
      },
      next ? OPEN_MS : CLOSE_MS
    )
  }
  const links = () => Array.from(card.current?.querySelectorAll<HTMLAnchorElement>("a") ?? [])
  const back = () => {
    setOpen(false)
    anchor.current?.focus()
  }
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = links()
    const at = all.indexOf(document.activeElement as HTMLAnchorElement)
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const step = event.key === "ArrowDown" ? 1 : -1
      all[(at + step + all.length) % all.length]?.focus()
    } else if (event.key === "ArrowLeft" || event.key === "Escape") {
      event.preventDefault()
      back()
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor
        asChild
        ref={anchor}
        aria-expanded={open}
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") {
            later(true)
          }
        }}
        onPointerLeave={() => {
          later(false)
        }}
        onFocus={(event) => {
          if (byKeyboard(event.currentTarget)) {
            setOpen(true)
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault()
            setOpen(true)
            // The card mounts on this render: its first link once it is there
            window.requestAnimationFrame(() => links()[0]?.focus())
          } else if (event.key === "Escape" && open) {
            event.preventDefault()
            setOpen(false)
          }
        }}
      >
        {trigger}
      </PopoverAnchor>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={14}
        // Opened by the pointer the focus stays where it is; the arrow key moves it in
        onOpenAutoFocus={(event) => {
          event.preventDefault()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
        }}
        onPointerEnter={() => {
          later(true)
        }}
        onPointerLeave={() => {
          later(false)
        }}
        onKeyDown={walk}
        ref={card}
        data-slot="nav-flyout"
        className="w-56 p-1.5"
      >
        <p className="px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          {t(item.label)}
        </p>
        <ul aria-label={t(item.label)} className="flex flex-col gap-0.5">
          {pages.map((child) => (
            <li key={child.key}>
              <Link
                to={child.to}
                {...(keepsSearch(child) ? { search: true } : {})}
                data-active={child.key === activeChild}
                onClick={() => {
                  setOpen(false)
                  onPick()
                }}
                className={cn(
                  "flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-popover-foreground outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent",
                  "data-[active=true]:bg-accent data-[active=true]:font-medium [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground data-[active=true]:[&>svg]:text-primary"
                )}
              >
                <child.icon aria-hidden="true" />
                <span className="truncate">{t(child.label)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
