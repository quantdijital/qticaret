import { Link, useRouterState } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@qticaret/admin-ui/ui/sidebar"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { BrandMark } from "@/features/appearance/components/brand-mark"
import { useMe } from "@/features/auth/api"
import { SupportUnreadBadge } from "@/features/support/components/unread-badge"
import { AttentionBadge } from "./attention-badge"
import { activeKey, navFor } from "./navigation"
import type { NavItem } from "./navigation"

// The active item: a raised surface, a brand-coloured icon and a marker bar (the shop panel's)
const ITEM_CLASS = cn(
  "relative h-9 gap-3 px-2.5 text-sidebar-foreground/90 [&>svg]:text-sidebar-muted-foreground",
  "data-[active=true]:[&>svg]:text-sidebar-primary",
  "before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-sidebar-primary before:opacity-0",
  "data-[active=true]:before:opacity-100 group-data-[collapsible=icon]:before:hidden"
)

function NavEntry({ item, active }: { item: NavItem; active: boolean }) {
  const { t } = useTranslation()
  const { setOpenMobile } = useSidebar()
  const label = t(`nav.${item.key}`)
  if (!item.to) {
    // A section still to come: seen, named as such, not reachable
    const soon = t("nav.soon")
    return (
      <SidebarMenuItem>
        <SidebarMenuButton disabled tooltip={`${label} · ${soon}`} className={ITEM_CLASS}>
          <item.icon />
          <span>{label}</span>
          <span className="ml-auto text-[11px] text-sidebar-muted-foreground group-data-[collapsible=icon]:hidden">
            {soon}
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={label} className={ITEM_CLASS}>
        {/* On a phone the menu is a drawer: a choice closes it, the page shows */}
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
      {item.badge === "support" ? <SupportUnreadBadge /> : null}
      {item.badge === "attention" ? <AttentionBadge /> : null}
    </SidebarMenuItem>
  )
}

// A pointer sweeping across the menu does not open it; one stopping on it does (the shop panel's)
const PEEK_OPEN_MS = 50
const PEEK_CLOSE_MS = 200

/**
 * The control plane's menu: the platform's mark on top (its logo or name,
 * "Üst panel"), the sections. With `onPeek` (the "auto" behaviour) it opens
 * over the page while the pointer rests on it.
 */
export function AppSidebar({
  peek = false,
  onPeek,
}: {
  peek?: boolean
  onPeek?: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const me = useMe()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const active = activeKey(pathname)
  const timer = useRef<number | undefined>(undefined)
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
    },
    []
  )
  const hover = (open: boolean) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(
      () => {
        onPeek?.(open)
      },
      open ? PEEK_OPEN_MS : PEEK_CLOSE_MS
    )
  }
  return (
    <Sidebar
      collapsible="icon"
      variant="inset"
      peek={peek}
      className="border-r-0"
      {...(onPeek
        ? {
            onMouseEnter: () => {
              hover(true)
            },
            onMouseLeave: () => {
              hover(false)
            },
          }
        : {})}
    >
      <SidebarHeader className="h-[var(--layout-topbar-height)] justify-center px-3">
        <BrandMark folds />
      </SidebarHeader>
      <SidebarContent className="gap-0 px-1 pt-2">
        <nav aria-label={t("nav.label")} className="contents">
          {navFor(me?.role).map((group) => (
            <SidebarGroup key={group.key ?? "main"} className="py-1.5">
              {group.key ? (
                <SidebarGroupLabel className="h-7 text-[11px] font-medium tracking-wide text-sidebar-muted-foreground group-data-[collapsible=icon]:pointer-events-none">
                  {t(`nav.groups.${group.key}`)}
                </SidebarGroupLabel>
              ) : null}
              <SidebarGroupContent>
                <SidebarMenu className="gap-0.5">
                  {group.items.map((item) => (
                    <NavEntry key={item.key} item={item} active={item.key === active} />
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
