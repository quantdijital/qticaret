import { Link, useRouterState } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import {
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@qticaret/admin-ui/ui/sidebar"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { NavItem } from "./nav-item"
import { NavFlyout } from "./nav-flyout"

// On the light menu the active line is a white row raised on the frame (the owner's
// approved look, 2026-12-11); on an ink or brand menu, its accent surface
const LIGHT_ACTIVE = cn(
  "group-data-[sidebar-tone=light]/sidebar-wrapper:data-[active=true]:bg-card",
  "group-data-[sidebar-tone=light]/sidebar-wrapper:data-[active=true]:text-foreground",
  "group-data-[sidebar-tone=light]/sidebar-wrapper:data-[active=true]:shadow-xs",
  "group-data-[sidebar-tone=light]/sidebar-wrapper:data-[active=true]:ring-1",
  "group-data-[sidebar-tone=light]/sidebar-wrapper:data-[active=true]:ring-sidebar-border"
)

// The active line, an item or a page under one: a raised surface, full text and a
// brand-coloured icon; no bar on its left (the owner, 2026-12-11)
const ITEM_CLASS = cn(
  "relative h-8 gap-2.5 px-2.5 text-sidebar-foreground/90 [&>svg]:text-sidebar-muted-foreground",
  "data-[active=true]:text-sidebar-accent-foreground data-[active=true]:[&>svg]:text-sidebar-primary",
  LIGHT_ACTIVE
)

/** Whether a page under this item keeps the address's search: a report keeps its period. */
function keepsSearch(item: NavItem, page: NavItem, pathname: string): boolean {
  return page.keepSearch === true && (pathname === item.to || pathname.startsWith(`${item.to}/`))
}

// A count waiting under an item: a small quiet number at the line's end
const BADGE_CLASS = "text-[11px] font-normal text-sidebar-muted-foreground tabular-nums"

/** One menu line. On a phone the menu is a drawer: a choice closes it, so the page shows. */
export function NavLink({
  item,
  active,
  badge,
}: {
  item: NavItem
  active: boolean
  badge?: number | undefined
}) {
  const { t } = useTranslation()
  const { setOpenMobile } = useSidebar()
  const label = t(item.label)
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={label} className={ITEM_CLASS}>
        <Link
          to={item.to}
          onClick={() => {
            setOpenMobile(false)
          }}
        >
          <item.icon />
          <span>{label}</span>
        </Link>
      </SidebarMenuButton>
      {badge ? (
        <SidebarMenuBadge
          className={cn(
            BADGE_CLASS,
            "top-1.5 peer-hover/menu-button:text-sidebar-muted-foreground peer-data-[active=true]/menu-button:text-sidebar-muted-foreground"
          )}
        >
          {formatCount(badge)}
        </SidebarMenuBadge>
      ) : null}
    </SidebarMenuItem>
  )
}

/**
 * A line with pages under it. Open, it folds them out under itself (its
 * place remembered); folded to icons, its icon opens the item's own list
 * and pointing at it shows the pages in a card beside it.
 */
export function NavParent({
  item,
  pages,
  active,
  activeChild,
  open,
  onOpenChange,
  badge,
}: {
  item: NavItem
  /** Its pages the person may open, its own list first. */
  pages: NavItem[]
  active: boolean
  activeChild: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  badge?: number | undefined
}) {
  const { t } = useTranslation()
  const { state, isMobile, setOpenMobile } = useSidebar()
  const id = useId()
  const pathname = useRouterState({ select: (router) => router.location.pathname })
  const keeps = (page: NavItem) => keepsSearch(item, page, pathname)
  const label = t(item.label)
  const closeDrawer = () => {
    setOpenMobile(false)
  }

  if (state === "collapsed" && !isMobile) {
    return (
      <SidebarMenuItem>
        <NavFlyout
          item={item}
          pages={pages}
          activeChild={activeChild}
          keepsSearch={keeps}
          onPick={closeDrawer}
          trigger={
            <SidebarMenuButton asChild isActive={active} className={ITEM_CLASS}>
              <Link to={item.to}>
                <item.icon />
                <span>{label}</span>
              </Link>
            </SidebarMenuButton>
          }
        />
      </SidebarMenuItem>
    )
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active && !open}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          onOpenChange(!open)
        }}
        className={cn(ITEM_CLASS, "group/parent")}
      >
        <item.icon />
        <span className="flex-1 truncate">{label}</span>
        {badge ? <span className={BADGE_CLASS}>{formatCount(badge)}</span> : null}
        <ChevronRight
          aria-hidden="true"
          className="ml-auto size-4 shrink-0 text-sidebar-muted-foreground transition-transform duration-200 group-aria-expanded/parent:rotate-90"
        />
      </SidebarMenuButton>
      {open ? (
        <SidebarMenuSub id={id} className="mr-0 gap-0.5 pr-0">
          {pages.map((page) => (
            <SidebarMenuSubItem key={page.key}>
              <SidebarMenuSubButton
                asChild
                isActive={page.key === activeChild}
                className={cn(
                  "h-8 gap-2.5 text-sidebar-foreground/85 [&>svg]:text-sidebar-muted-foreground data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground data-[active=true]:[&>svg]:text-sidebar-primary",
                  LIGHT_ACTIVE
                )}
              >
                <Link to={page.to} {...(keeps(page) ? { search: true } : {})} onClick={closeDrawer}>
                  <page.icon />
                  <span>{t(page.label)}</span>
                </Link>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      ) : null}
    </SidebarMenuItem>
  )
}
