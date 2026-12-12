import { useQuery } from "@tanstack/react-query"
import { useRouterState } from "@tanstack/react-router"
import { useState, useSyncExternalStore } from "react"
import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { SidebarInset, SidebarProvider } from "@qticaret/admin-ui/ui/sidebar"
import { AssistantProvider } from "@/features/assistant/assistant-context"
import { AssistantPanel } from "@/features/assistant/assistant-panel"
import { appearanceQuery } from "@/features/settings/api/appearance"
import { AppSidebar } from "./app-sidebar"
import { MaintenanceBanner } from "./maintenance-banner"
import { PlanStatusBanner } from "./plan-status-banner"
import { SupportSessionBanner } from "./support-session-banner"
import { ReauthHost } from "./reauth-host"
import { AppLockGate } from "@/features/native/app-lock-gate"
import { MobileTopBar } from "@qticaret/admin-ui/patterns/mobile-top-bar"
import { PanelTabBar } from "./panel-tab-bar"
import { PhoneStoreMark } from "./phone-store-mark"
import { PhoneTabBack } from "./phone-tab-back"
import { PullToRefresh } from "./pull-to-refresh"
import { Topbar } from "./topbar"
import { useDocumentIcon } from "./use-document-icon"
import { useThemeColor } from "./use-theme-color"
import { usePushMessages } from "@/features/push/use-push-messages"
import { useRenewPushDevice } from "@/features/push/renew-device"
import { useDocumentTitleName } from "@qticaret/admin-ui/hooks/use-document-title"
import { useStoreName } from "@/features/settings/api/store"

// shadcn's sidebar reads its widths from these two; the layout tokens feed them
const SIDEBAR_STYLE = {
  "--sidebar-width": "var(--layout-sidebar-width)",
  "--sidebar-width-icon": "var(--layout-sidebar-width-icon)",
  // The top bar inside the inset sheet: 56px, the menu's head and sticky bars below it alike
  "--layout-topbar-height": "3.5rem",
} as CSSProperties

const LIGHT_FRAME_STYLE = { ...SIDEBAR_STYLE, "--sidebar": "var(--background)" } as CSSProperties

const TABLET = "(min-width: 768px) and (max-width: 1023px)"

const subscribeTablet = (onChange: () => void) => {
  if (typeof window.matchMedia !== "function") {
    return () => undefined
  }
  const media = window.matchMedia(TABLET)
  media.addEventListener("change", onChange)
  return () => {
    media.removeEventListener("change", onChange)
  }
}

/** Whether the window is tablet-wide: the menu folds to its icons there. */
function useIsTablet(): boolean {
  return useSyncExternalStore(
    subscribeTablet,
    () => typeof window.matchMedia === "function" && window.matchMedia(TABLET).matches,
    () => false
  )
}

/**
 * Menu, top bar and the page, which uses the whole width (docs/18 §2
 * "Yerleşim"). The menu behaves as the shop chose in Appearance: open,
 * icons only, or icons that open over the page while pointed at. The
 * toggle still opens or closes it until the next visit. Settings has a
 * menu of its own beside the page (the owner, 2026-10-31: on a laptop the
 * two side by side left the page cramped), so there the menu is icons that
 * open while pointed at; one open on the way in opens again on the way out.
 * The assistant, when the shop has it on, sits on the right beside the page.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { data: appearance } = useQuery(appearanceQuery())
  useDocumentTitleName(useStoreName())
  // The tab's icon is the shop's site icon, as the menu's mark is
  useDocumentIcon(appearance?.values.favicon_url)
  // The phone's bar in the shop's colour; a push heard by the service worker rings the bell now
  useThemeColor(appearance?.values.brand_color)
  usePushMessages()
  // A device still subscribed is saved again: the server drops them on a password or role change
  useRenewPushDevice()
  const inSettings = useRouterState({
    select: (state) =>
      state.location.pathname === "/settings" || state.location.pathname.startsWith("/settings/"),
  })
  // A tablet (768–1023 px) has no room for the menu open beside the page (spec §16)
  const tablet = useIsTablet()
  const folded = inSettings || tablet
  const chosen = appearance?.values.sidebar_mode ?? "expanded"
  // In settings and on a tablet the menu is icons that open while pointed at, whatever the choice
  const mode = folded ? "auto" : chosen
  const [pinned, setPinned] = useState(mode === "expanded")
  const [peek, setPeek] = useState(false)
  // A saved choice applies at once
  const [appliedChoice, setAppliedChoice] = useState(chosen)
  if (appliedChoice !== chosen) {
    setAppliedChoice(chosen)
    setPinned(chosen === "expanded" && !folded)
    setPeek(false)
  }
  // Entering settings (or narrowing to a tablet) folds a menu open by choice or by the
  // toggle; leaving opens it again as it was
  const [foldedNow, setFoldedNow] = useState(folded)
  const [pinnedBefore, setPinnedBefore] = useState(pinned)
  if (foldedNow !== folded) {
    setFoldedNow(folded)
    if (folded) {
      setPinnedBefore(pinned)
      setPinned(false)
    } else {
      setPinned(pinnedBefore)
    }
    setPeek(false)
  }
  const peeking = mode === "auto" && peek && !pinned
  // A light menu sits on the frame's own tone (the page's), the sheet raised on it
  const tone = appearance?.values.sidebar ?? "light"
  return (
    <AssistantProvider>
      <SidebarProvider
        data-sidebar-tone={tone}
        style={tone === "light" ? LIGHT_FRAME_STYLE : SIDEBAR_STYLE}
        open={pinned || peeking}
        onOpenChange={(open) => {
          setPinned(open)
          setPeek(false)
        }}
      >
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm"
        >
          {t("app.skipToContent")}
        </a>
        <AppSidebar peek={peeking} {...(mode === "auto" ? { onPeek: setPeek } : {})} />
        {/* The page on a raised sheet inset in the menu's frame (shadcn's inset sidebar, the
            owner 2026-12-11): at least the window's height, the window the one that scrolls.
            Inside it the page's ground is the sheet's, so sticky bars match it. A phone keeps
            the page full-bleed. */}
        <SidebarInset className="min-w-0 bg-background md:min-h-[calc(100svh-(--spacing(4)))] md:bg-card md:ring-1 md:ring-foreground/6 md:[--background:var(--card)] md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0">
          {/* A phone's own bars (spec §2): the app bar here, the tabs at the foot; the top bar is wider screens' */}
          <MobileTopBar brand={<PhoneStoreMark />} />
          <Topbar />
          <SupportSessionBanner />
          <PlanStatusBanner />
          <MaintenanceBanner />
          {/* SidebarInset is the page's one <main>; this is the skip link's target. The
              phone's safe areas (notch, home bar) pad it in the installed panel (adr/0094 §2) */}
          <div
            id="content"
            // A flex column as tall as the window: the page grows to its foot (admin-ui theme/page-fill.css)
            data-page-fill=""
            tabIndex={-1}
            className="w-full flex-1 pt-6 pr-[max(var(--page-padding),var(--sar))] pb-[calc(1.5rem_+_var(--sab))] pl-[max(var(--page-padding),var(--sal))] outline-none max-md:pt-1 max-md:pb-[calc(1.5rem_+_max(var(--bottom-chrome),var(--sab)))] lg:pt-8 lg:pr-[var(--page-padding-wide)] lg:pb-8 lg:pl-[var(--page-padding-wide)]"
          >
            <PhoneTabBack>{children}</PhoneTabBack>
          </div>
        </SidebarInset>
        {/* The assistant (adr/0079 §9): a column that pushes the page aside */}
        <AssistantPanel />
        <PanelTabBar />
        <PullToRefresh />
        <ReauthHost />
        <AppLockGate />
      </SidebarProvider>
    </AssistantProvider>
  )
}
