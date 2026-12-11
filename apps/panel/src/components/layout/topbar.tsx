import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ExternalLink, LogOut, Search, Settings, ShieldCheck } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Avatar, AvatarFallback } from "@qticaret/admin-ui/ui/avatar"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { Kbd, KbdGroup } from "@qticaret/admin-ui/ui/kbd"
import { Separator } from "@qticaret/admin-ui/ui/separator"
import { SidebarTrigger } from "@qticaret/admin-ui/ui/sidebar"
import { AssistantButton } from "@/features/assistant/assistant-button"
import { useCurrentUser, useLogout } from "@/features/auth/api/me"
import { useStaff } from "@/features/auth/api/staff"
import { AppShopMenuItems } from "@/features/auth/components/app-shop-menu"
import { NotificationBell } from "@/features/notifications/notification-bell"
import { seoSettingsQuery } from "@/features/settings/api/seo"
import { storefrontHome } from "@/features/storefront/layout/preview-url"
import { isAppBuild } from "@/lib/connection"
import { CommandMenu } from "./command-menu"

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts
  return letters.map((part) => (part ?? "").slice(0, 1).toLocaleUpperCase("tr")).join("")
}

/** Search, the shop's storefront, the assistant (adr/0079 §9) and the account, above every page. */
export function Topbar() {
  const { t } = useTranslation()
  const [commandOpen, setCommandOpen] = useState(false)
  const { data: seo } = useQuery(seoSettingsQuery())
  // The bound domain, else the storefront address the backend gives (no domain yet);
  // none until the settings are read, so it never points elsewhere first
  const store = seo ? storefrontHome(seo.values.canonical_host, seo.storefront_url) : null

  return (
    // The installed panel's safe areas (notch, rounded corners) pad it; zero in a browser tab
    <header className="sticky top-0 z-20 flex h-[calc(var(--layout-topbar-height)_+_env(safe-area-inset-top))] shrink-0 items-center gap-3 border-b bg-card pt-[env(safe-area-inset-top)] pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] lg:pr-[var(--page-padding-wide)] lg:pl-[var(--page-padding-wide)]">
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
        <AccountMenu />
      </div>
      <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} />
    </header>
  )
}

function AccountMenu() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()
  const staff = useStaff()
  const logout = useLogout(() => void navigate({ to: "/login" }))
  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(" ")
  const name = fullName !== "" ? fullName : (user?.email ?? "")

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-1.5" aria-label={t("nav.account")}>
          <Avatar className="size-7">
            <AvatarFallback className="bg-primary text-[11px] font-semibold text-primary-foreground">
              {initials(name)}
            </AvatarFallback>
          </Avatar>
          <span className="hidden max-w-40 truncate text-sm font-medium lg:inline">{name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
          {staff?.role ? (
            <span className="mt-1 block text-xs text-muted-foreground">
              {t(`staff.roles.${staff.role}`)}
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/settings/security">
            <ShieldCheck />
            {t("settings.sections.security")}
          </Link>
        </DropdownMenuItem>
        {staff?.can.settings ? (
          <DropdownMenuItem asChild>
            <Link to="/settings">
              <Settings />
              {t("topbar.storeSettings")}
            </Link>
          </DropdownMenuItem>
        ) : null}
        {isAppBuild() ? <AppShopMenuItems /> : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            logout.mutate()
          }}
        >
          <LogOut />
          {t("nav.logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
