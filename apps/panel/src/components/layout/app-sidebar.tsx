import { useQuery } from "@tanstack/react-query"
import { useRouterState } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@qticaret/admin-ui/ui/sidebar"
import { pendingBadges, pendingQuery } from "@/features/dashboard/api/pending"
import { tasksQuery } from "@/features/dashboard/api/tasks"
import { useExtensionAttention } from "@/features/extensions/use-extensions"
import { EXTENSIONS_ITEM, FOOTER_ITEMS, NAV_GROUPS, childFor, itemFor } from "./navigation"
import { NavLink, NavParent } from "./nav-entry"
import { NavMorePill } from "./nav-more-pill"
import { NavUser } from "./nav-user"
import { StoreMark } from "./store-mark"
import { useNavAccess } from "./use-nav-access"
import { useOpenGroups } from "./use-open-groups"
import { PeekHoldProvider, usePeek } from "./use-peek"

export { NavLink } from "./nav-entry"

/**
 * The menu (the owner, 2026-12-11: "açıklayıcı ve kolay"): the shop on
 * top, short groups of lines each with its icon, pages folding out under
 * their item, the signed-in person at the foot. No scrollbar: a pill says
 * how many lines are below. Folded to icons, the groups are thin lines and
 * an item's pages open in a card beside its icon. With `onPeek` (the
 * "auto" behaviour) it opens over the page while the pointer rests on it,
 * and folds back once it leaves.
 */
export function AppSidebar({
  peek = false,
  onPeek,
}: {
  peek?: boolean
  onPeek?: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const { state } = useSidebar()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  // One line lit: İade talepleri, not Siparişler too, on its page
  const activeItem = itemFor(pathname)
  const active = activeItem?.key
  const activeChild = activeItem ? childFor(activeItem, pathname)?.key : undefined
  // What waits under an item: orders to ship, reviews and questions to approve, contact
  // messages not yet handled, sold-out stock (docs/06 "Dashboard")
  const { data: tasks } = useQuery(tasksQuery())
  const { data: pending } = useQuery(pendingQuery())
  // Eklentiler: how many need the shop (an account to finish, barcodes running out)
  const waiting = useExtensionAttention()
  const badges: Record<string, number | undefined> = {
    ...pendingBadges(pending),
    orders: tasks?.to_ship,
    [EXTENSIONS_ITEM.key]: waiting,
  }
  // An item behind a flag or a capability shows once both are known and allow it;
  // its pages hold its gate and their own
  const allowed = useNavAccess()
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(allowed).map((item) => ({
      item,
      pages: (item.children ?? []).filter(allowed),
    })),
  })).filter((group) => group.items.length > 0)
  const [isOpen, setOpen] = useOpenGroups()
  const content = useRef<HTMLDivElement | null>(null)
  // Folded, the icons start at the top, wherever the open menu was scrolled to
  useEffect(() => {
    if (state === "collapsed" && content.current) {
      content.current.scrollTop = 0
    }
  }, [state])
  // Held open while its account menu or an item's card is open (their content is outside it)
  const frame = useRef<HTMLDivElement | null>(null)
  const hover = usePeek(onPeek, frame)

  return (
    <Sidebar
      collapsible="icon"
      variant="inset"
      peek={peek}
      className="border-r-0"
      {...(onPeek ? { ref: frame, onMouseEnter: hover.enter, onMouseLeave: hover.leave } : {})}
    >
      <PeekHoldProvider value={hover.hold}>
        {/* Below the status bar in the store app, as the top bar (styles/globals.css --sat) */}
        <SidebarHeader className="h-[calc(var(--layout-topbar-height)_+_var(--sat))] shrink-0 justify-center px-3 pt-[var(--sat)]">
          <StoreMark />
        </SidebarHeader>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {/* No scrollbar, open or folded (the owner, 2026-12-11): the pill below says what is out of sight */}
          <SidebarContent
            ref={content}
            // An item scrolled into view (a keyboard's focus, a link brought up) stops above the
            // "↓ aşağı" pill at the foot, which would otherwise lie over it and take its click
            className="scroll-pb-14 gap-0 px-1 pt-1 pb-2 group-data-[collapsible=icon]:overflow-y-auto"
          >
            {/* A landmark screen readers list as the menu; `contents` keeps the sidebar's layout */}
            <nav aria-label={t("nav.label")} className="contents">
              {groups.map((group, index) => (
                <SidebarGroup key={group.key ?? `main-${index}`} className="py-1">
                  {group.key ? (
                    <>
                      <SidebarGroupLabel className="h-7 text-[11px] font-medium tracking-wide text-sidebar-muted-foreground group-data-[collapsible=icon]:hidden">
                        {t(`nav.groups.${group.key}`)}
                      </SidebarGroupLabel>
                      {/* Folded, a group's name is a thin line between the icons */}
                      <SidebarSeparator
                        aria-hidden="true"
                        className="mx-1.5 mb-2 hidden group-data-[collapsible=icon]:block"
                      />
                    </>
                  ) : null}
                  <SidebarGroupContent>
                    <SidebarMenu className="gap-0.5">
                      {group.items.map(({ item, pages }) =>
                        pages.length > 1 ? (
                          <NavParent
                            key={item.key}
                            item={item}
                            pages={pages}
                            active={item.key === active}
                            activeChild={item.key === active ? activeChild : undefined}
                            open={isOpen(item.key, item.key === active)}
                            onOpenChange={(open) => {
                              setOpen(item.key, open)
                            }}
                            badge={badges[item.key]}
                          />
                        ) : (
                          <NavLink
                            key={item.key}
                            item={item}
                            active={item.key === active}
                            badge={badges[item.key]}
                          />
                        )
                      )}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              ))}
            </nav>
          </SidebarContent>
          <NavMorePill box={content} />
        </div>
        <SidebarFooter className="gap-1 px-3 pt-2 pb-[calc(0.25rem_+_var(--sab))]">
          <SidebarMenu className="gap-0.5">
            {FOOTER_ITEMS.filter(allowed).map((item) => (
              <NavLink
                key={item.key}
                item={item}
                active={active === item.key}
                badge={badges[item.key]}
              />
            ))}
          </SidebarMenu>
          <NavUser />
        </SidebarFooter>
        <SidebarRail />
      </PeekHoldProvider>
    </Sidebar>
  )
}
