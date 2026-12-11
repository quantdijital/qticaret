import { Link, useNavigate } from "@tanstack/react-router"
import { ChevronsUpDown, LogOut, Settings, ShieldCheck } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Avatar, AvatarFallback } from "@qticaret/admin-ui/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@qticaret/admin-ui/ui/sidebar"
import { useCurrentUser, useLogout } from "@/features/auth/api/me"
import { useStaff } from "@/features/auth/api/staff"
import { AppShopMenuItems } from "@/features/auth/components/app-shop-menu"
import { isAppBuild } from "@/lib/connection"
import { useHoldPeek } from "./use-peek"

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts
  return letters.map((part) => (part ?? "").slice(0, 1).toLocaleUpperCase("tr")).join("")
}

/**
 * The signed-in person at the foot of the menu (shadcn's sidebar blocks,
 * the owner 2026-12-11): avatar, name and role; folded, the avatar alone.
 * It opens the account's menu: security, the store's settings, sign out.
 */
export function NavUser() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { isMobile, setOpenMobile } = useSidebar()
  const user = useCurrentUser()
  const staff = useStaff()
  const logout = useLogout(() => void navigate({ to: "/login" }))
  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(" ")
  const name = fullName !== "" ? fullName : (user?.email ?? "")
  const role = staff?.role ? t(`staff.roles.${staff.role}`) : (user?.email ?? "")
  const close = () => {
    setOpenMobile(false)
  }
  // Its menu opens outside the peeking sidebar: the sidebar stays open meanwhile
  const [open, setOpen] = useState(false)
  useHoldPeek(open)

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              aria-label={t("nav.account")}
              className="gap-2.5 px-1.5 data-[state=open]:bg-sidebar-accent"
            >
              <Avatar className="size-8 rounded-md">
                <AvatarFallback className="rounded-md bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
                  {initials(name)}
                </AvatarFallback>
              </Avatar>
              <span className="grid min-w-0 flex-1 text-left leading-tight">
                <span className="truncate text-sm font-medium text-sidebar-foreground">{name}</span>
                <span className="truncate text-xs text-sidebar-muted-foreground">{role}</span>
              </span>
              <ChevronsUpDown className="ml-auto size-4 text-sidebar-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? "top" : "right"}
            align="end"
            sideOffset={8}
            className="w-60"
          >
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
              <Link to="/settings/security" onClick={close}>
                <ShieldCheck />
                {t("settings.sections.security")}
              </Link>
            </DropdownMenuItem>
            {staff?.can.settings ? (
              <DropdownMenuItem asChild>
                <Link to="/settings" onClick={close}>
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
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
