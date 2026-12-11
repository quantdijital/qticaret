import { Link, useNavigate } from "@tanstack/react-router"
import { LogOut, UserRound } from "lucide-react"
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
import { SidebarTrigger } from "@qticaret/admin-ui/ui/sidebar"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { displayName, useMe, useSignOut } from "@/features/auth/api"
import { initials } from "@/lib/names"
import { OperationsMenu } from "./operations-menu"

function AccountMenu() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const me = useMe()
  const signOut = useSignOut(() => void navigate({ to: "/login" }))
  const name = me ? displayName(me) : ""
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-1.5" aria-label={t("nav.accountMenu")}>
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
          <span className="block truncate text-xs text-muted-foreground">{me?.email}</span>
          {me?.role ? (
            <span className="mt-1 block text-xs text-muted-foreground">
              {t(`roles.${me.role}`)}
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/account">
            <UserRound />
            {t("nav.account")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            signOut.mutate()
          }}
        >
          <LogOut />
          {t("nav.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const ENVIRONMENTS = ["production", "staging"] as const

/**
 * Which control plane this is, from the build (`VITE_CP_ENVIRONMENT`:
 * `production` or `staging`); nothing on a developer's machine, where
 * the panel looks as it will once deployed (owner rule: no test words).
 */
function EnvironmentBadge() {
  const { t } = useTranslation()
  const value = import.meta.env.VITE_CP_ENVIRONMENT
  const known = ENVIRONMENTS.find((each) => each === value)
  if (!known) {
    return null
  }
  return (
    <span
      className={cn(
        "hidden h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium sm:inline-flex",
        known === "production" ? "text-foreground" : "border-warning/40 text-warning-text"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          known === "production" ? "bg-success" : "bg-warning"
        )}
      />
      {t(`app.environment.${known}`)}
    </span>
  )
}

/**
 * The top bar (stage one of the redesign): the menu's toggle and the
 * environment on the left, the place the fleet-wide shop search will take
 * (stage two) in the middle, the operations under way and the account on
 * the right.
 */
export function Topbar() {
  const { t } = useTranslation()
  return (
    <header className="sticky top-0 z-20 flex h-[var(--layout-topbar-height)] md:rounded-t-xl shrink-0 items-center gap-3 border-b bg-card px-4 lg:px-[var(--page-padding-wide)]">
      <SidebarTrigger
        aria-label={t("common.menu")}
        className="-ml-1 size-9 text-muted-foreground"
      />
      <EnvironmentBadge />
      {/* Stage two: the global shop search (Mağaza No, name, address) goes here */}
      <div data-slot="search" className="min-w-0 flex-1" />
      <div className="flex items-center gap-1">
        <OperationsMenu />
        <AccountMenu />
      </div>
    </header>
  )
}
