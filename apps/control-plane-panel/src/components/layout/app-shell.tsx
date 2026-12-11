import { useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { SidebarInset, SidebarProvider } from "@qticaret/admin-ui/ui/sidebar"
import { useShownAppearance } from "@/features/appearance/shown"
import { useRenewPushDevice } from "@/features/push/renew-device"
import { usePushMessages } from "@/features/push/use-push-messages"
import { useThemeColor } from "@/features/push/use-theme-color"
import { AppSidebar } from "./app-sidebar"
import { StepUpHost } from "./step-up-host"
import { Topbar } from "./topbar"

// shadcn's sidebar reads its widths from these two; the layout tokens feed them
const SIDEBAR_STYLE = {
  "--sidebar-width": "var(--layout-sidebar-width)",
  "--sidebar-width-icon": "var(--layout-sidebar-width-icon)",
} as CSSProperties

/**
 * The menu on the left, the top bar and the page beside it (docs/18 §2
 * "Yerleşim"). The menu behaves as the platform's look says (adr/0061 Ek
 * 2026-12-10): open, icons only, or icons that open over the page while
 * pointed at; the toggle opens or folds it until the next visit.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  // This device's push renewed for the member, and the service worker heard (adr/0094)
  useRenewPushDevice()
  usePushMessages()
  const look = useShownAppearance()
  useThemeColor(look.brand_color)
  const mode = look.sidebar_mode
  const [pinned, setPinned] = useState(mode === "expanded")
  const [peek, setPeek] = useState(false)
  // A saved (or previewed) choice applies at once
  const [applied, setApplied] = useState(mode)
  if (applied !== mode) {
    setApplied(mode)
    setPinned(mode === "expanded")
    setPeek(false)
  }
  const peeking = mode === "auto" && peek && !pinned
  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm"
      >
        {t("app.skipToContent")}
      </a>
      <SidebarProvider
        style={SIDEBAR_STYLE}
        className="min-h-0 flex-1"
        open={pinned || peeking}
        onOpenChange={(open) => {
          setPinned(open)
          setPeek(false)
        }}
      >
        <AppSidebar peek={peeking} {...(mode === "auto" ? { onPeek: setPeek } : {})} />
        {/* The page on a raised sheet inset in the menu's frame, as the store panel's; a phone keeps it full-bleed */}
        <SidebarInset className="min-w-0 bg-background md:bg-card md:ring-1 md:ring-foreground/6 md:[--background:var(--card)] md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0">
          <Topbar />
          {/* SidebarInset is the page's one <main>; this is the skip link's target */}
          <div
            id="content"
            tabIndex={-1}
            className="w-full flex-1 px-[var(--page-padding)] py-6 outline-none lg:px-[var(--page-padding-wide)] lg:py-8"
          >
            {children}
          </div>
        </SidebarInset>
        <StepUpHost />
      </SidebarProvider>
    </div>
  )
}
