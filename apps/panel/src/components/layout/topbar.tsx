import { useQuery } from "@tanstack/react-query"
import { ExternalLink, Search } from "lucide-react"
import { useState } from "react"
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

/**
 * Search, the shop's storefront, the assistant (adr/0079 §9) and the bell,
 * above every page; the account is at the menu's foot (nav-user.tsx).
 */
export function Topbar() {
  const { t } = useTranslation()
  const [commandOpen, setCommandOpen] = useState(false)
  const { data: seo } = useQuery(seoSettingsQuery())
  // The bound domain, else the storefront address the backend gives (no domain yet);
  // none until the settings are read, so it never points elsewhere first
  const store = seo ? storefrontHome(seo.values.canonical_host, seo.storefront_url) : null

  return (
    // The installed panel's safe areas (notch, rounded corners) pad it; zero in a browser tab
    <header className="sticky top-0 z-20 flex md:rounded-t-xl h-[calc(var(--layout-topbar-height)_+_var(--sat))] shrink-0 items-center gap-3 border-b bg-card pt-[var(--sat)] pr-[max(1rem,var(--sar))] pl-[max(1rem,var(--sal))] lg:pr-[var(--page-padding-wide)] lg:pl-[var(--page-padding-wide)]">
      <SidebarTrigger
        aria-label={t("common.menu")}
        className="-ml-1 size-9 text-muted-foreground"
      />
      <Separator orientation="vertical" className="h-5" />
      <button
        type="button"
        onClick={() => {
          setCommandOpen(true)
        }}
        className="flex h-9 w-full max-w-md min-w-0 items-center gap-2 rounded-md border bg-background px-3 text-sm text-muted-foreground transition-colors hover:border-input hover:text-foreground"
      >
        <Search className="size-4" />
        <span className="flex-1 truncate text-left">{t("command.trigger")}</span>
        <KbdGroup className="hidden sm:inline-flex">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </button>
      <div className="ml-auto flex items-center gap-2">
        {store ? (
          <Button asChild variant="outline" className="hidden h-9 md:inline-flex">
            <a
              href={store}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("topbar.viewStoreNewTab")}
            >
              <ExternalLink aria-hidden="true" />
              {t("topbar.viewStore")}
            </a>
          </Button>
        ) : null}
        <AssistantButton />
        <NotificationBell />
      </div>
      <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} />
    </header>
  )
}
