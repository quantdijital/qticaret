import { useQuery } from "@tanstack/react-query"
import { ExternalLink, Search } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Kbd, KbdGroup } from "@qticaret/admin-ui/ui/kbd"
import { Separator } from "@qticaret/admin-ui/ui/separator"
import { SidebarTrigger } from "@qticaret/admin-ui/ui/sidebar"
import { AssistantButton } from "@/features/assistant/assistant-button"
import { NotificationBell } from "@/features/notifications/notification-bell"
import { seoSettingsQuery } from "@/features/settings/api/seo"
import { storefrontHome } from "@/features/storefront/layout/preview-url"
import { CommandMenu } from "./command-menu"
import { onOpenCommandMenu } from "./command-open"
import { TopbarTrail } from "./topbar-trail"

/**
 * Above every page (the owner, 2026-12-11: "header'ı zenginleştirebiliriz"):
 * where the page is, search, the shop's storefront, the assistant
 * (adr/0079 §9) and the bell; creating starts from ⌘K's "Oluştur" or a
 * list's own button (the owner, 2026-12-12: "+ Yeni" did not belong here); the account is at the menu's foot
 * (nav-user.tsx). It answers its own width, not the window's (the menu
 * open or folded): narrow, the trail goes and the rest are icons.
 */
export function Topbar() {
  const { t } = useTranslation()
  const [commandOpen, setCommandOpen] = useState(false)
  // "Daha fazla"'s search on a phone opens this menu: one menu, one ⌘K
  useEffect(
    () =>
      onOpenCommandMenu(() => {
        setCommandOpen(true)
      }),
    []
  )
  const { data: seo } = useQuery(seoSettingsQuery())
  // The bound domain, else the storefront address the backend gives (no domain yet);
  // none until the settings are read, so it never points elsewhere first
  const store = seo ? storefrontHome(seo.values.canonical_host, seo.storefront_url) : null
  const openSearch = () => {
    setCommandOpen(true)
  }

  return (
    // The installed panel's safe areas (notch, rounded corners) pad it; zero in a browser tab.
    // The sheet's own ground, a little see-through, the page blurred under it as it scrolls
    <header className="@container/topbar sticky top-0 z-20 flex max-md:hidden h-[calc(var(--layout-topbar-height)_+_var(--sat))] shrink-0 items-center gap-2 border-b bg-card/85 pt-[var(--sat)] pr-[max(1rem,var(--sar))] pl-[max(1rem,var(--sal))] backdrop-blur-md backdrop-saturate-150 md:rounded-t-xl lg:pr-[var(--page-padding-wide)] lg:pl-[var(--page-padding-wide)]">
      <SidebarTrigger
        aria-label={t("common.menu")}
        className="-ml-1 size-8 shrink-0 text-muted-foreground"
      />
      <Separator
        orientation="vertical"
        className="hidden data-[orientation=vertical]:h-4 @md/topbar:block"
      />
      <div className="flex min-w-0 flex-1 items-center">
        <TopbarTrail />
      </div>
      {/* The field when there is room (a tablet with the menu open too); a magnifier otherwise, ⌘K either way */}
      <button
        type="button"
        onClick={openSearch}
        aria-keyshortcuts="Meta+K Control+K"
        className="hidden h-8 w-64 min-w-0 shrink items-center gap-2 rounded-md border bg-background px-2.5 text-sm text-muted-foreground shadow-xs transition-colors outline-none hover:border-input hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @2xl/topbar:flex @5xl/topbar:w-80"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 truncate text-left">{t("command.trigger")}</span>
        <KbdGroup aria-hidden="true">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={openSearch}
        aria-label={t("topbar.search")}
        aria-keyshortcuts="Meta+K Control+K"
        className="size-8 shrink-0 text-muted-foreground @2xl/topbar:hidden"
      >
        <Search />
      </Button>
      <div className="flex shrink-0 items-center gap-1.5">
        {store ? (
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="hidden h-8 px-2 text-muted-foreground hover:text-foreground sm:inline-flex @5xl/topbar:px-2.5"
          >
            <a
              href={store}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("topbar.viewStoreNewTab")}
            >
              <ExternalLink aria-hidden="true" />
              <span className="hidden @5xl/topbar:inline">{t("topbar.viewStore")}</span>
            </a>
          </Button>
        ) : null}
        <Separator
          orientation="vertical"
          className="mx-0.5 hidden data-[orientation=vertical]:h-4 sm:block"
        />
        <AssistantButton />
        <NotificationBell />
      </div>
      <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} />
    </header>
  )
}
