import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ChevronRight, ExternalLink, LogOut, Search } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { Avatar, AvatarFallback } from "@qticaret/admin-ui/ui/avatar"
import { useCurrentUser, useLogout } from "@/features/auth/api/me"
import { useStaff } from "@/features/auth/api/staff"
import { pendingQuery } from "@/features/dashboard/api/pending"
import { returnRequestsQuery } from "@/features/orders/api/returns"
import { seoSettingsQuery } from "@/features/settings/api/seo"
import { useStoreName } from "@/features/settings/api/store"
import { storefrontHome } from "@/features/storefront/layout/preview-url"
import { openCommandMenu } from "@/components/layout/command-open"
import { initials } from "@/components/layout/initials"
import { moreGroups } from "@/components/layout/mobile-tabs"
import { navItem } from "@/components/layout/navigation"
import { useNavAccess } from "@/components/layout/use-nav-access"

// An inset group (spec §6): white rows on the grey ground, hairlines inset to the text
const GROUP = "overflow-hidden rounded-xl bg-card"
const ROW =
  "group/row flex min-h-12 items-center gap-3.5 pl-4 text-base outline-none active:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
const ROW_TEXT =
  "flex min-h-12 min-w-0 flex-1 items-center gap-2 border-b py-3 pr-4 group-last/item:border-b-0"

function Row({ icon, label, end }: { icon?: ReactNode; label: string; end?: ReactNode }) {
  return (
    <>
      {icon}
      <span className={ROW_TEXT}>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {end}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
      </span>
    </>
  )
}

/**
 * "Daha fazla" (spec §3, prototype 06; phones): search over the whole
 * panel, the signed-in person, then every screen the tabs do not hold, in
 * the menu's groups and under its gates, with what waits on them counted.
 * The storefront and signing out are here too, the desktop top bar's and
 * menu's on a wide screen.
 */
export function MorePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useCurrentUser()
  const staff = useStaff()
  const store = useStoreName()
  const allowed = useNavAccess()
  const logout = useLogout(() => void navigate({ to: "/login" }))
  const { data: seo } = useQuery(seoSettingsQuery())
  const storefront = seo ? storefrontHome(seo.values.canonical_host, seo.storefront_url) : null
  const { data: pending } = useQuery(pendingQuery())
  const returnsOpen = allowed(navItem("orders.returns"))
  const returns = useQuery({
    ...returnRequestsQuery({ status: "requested" }),
    enabled: returnsOpen,
  })
  // What waits, on the row that handles it (the sidebar's badges, page by page)
  const counts: Record<string, number | undefined> = {
    "orders.returns": returns.data?.count,
    "reviews.all": pending?.pending_reviews ?? undefined,
    "reviews.questions": pending?.pending_questions ?? undefined,
    "customers.contactMessages": pending?.unread_contact ?? undefined,
    inventory: pending?.out_of_stock ?? undefined,
  }
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(" ") || (user?.email ?? "")
  const role = staff?.role ? t(`staff.roles.${staff.role}`) : undefined
  const groups = moreGroups(allowed)
  const icon = (Icon: NavItemIcon) => (
    <Icon
      className="size-[22px] shrink-0 text-muted-foreground"
      strokeWidth={1.6}
      aria-hidden="true"
    />
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t("mobile.more.title")} />
      <button
        type="button"
        onClick={openCommandMenu}
        className="flex h-10 w-full items-center gap-2 rounded-xl bg-muted px-3 text-left text-base text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Search className="size-[18px] shrink-0" aria-hidden="true" />
        {t("mobile.more.search")}
      </button>
      <Link to="/settings/security" className={`${GROUP} ${ROW} gap-3 py-3 pr-4`}>
        <Avatar className="size-12">
          <AvatarFallback className="bg-muted text-base font-semibold">
            {initials(name)}
          </AvatarFallback>
        </Avatar>
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-[17px] font-medium">{name}</span>
          <span className="truncate text-sm text-muted-foreground">
            {[role, store].filter(Boolean).join(" · ")}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
      </Link>
      {groups.map((group, index) => (
        <section key={group.title ?? `group-${String(index)}`} className="flex flex-col gap-1.5">
          {group.title ? (
            <h2 className="px-4 text-[13px] font-medium text-muted-foreground">{t(group.title)}</h2>
          ) : null}
          <ul className={GROUP}>
            {group.rows.map((item) => {
              const count = counts[item.key]
              return (
                <li key={item.key} className="group/item">
                  <Link to={item.to} className={ROW}>
                    <Row
                      icon={icon(item.icon)}
                      label={t(item.label)}
                      end={
                        count ? (
                          <span className="text-[15px] text-muted-foreground tabular-nums">
                            {count}
                          </span>
                        ) : null
                      }
                    />
                  </Link>
                </li>
              )
            })}
            {index === 0 && storefront ? (
              <li className="group/item">
                <a href={storefront} target="_blank" rel="noopener noreferrer" className={ROW}>
                  <Row icon={icon(ExternalLink)} label={t("topbar.viewStore")} />
                </a>
              </li>
            ) : null}
          </ul>
        </section>
      ))}
      <ul className={GROUP}>
        <li className="group/item">
          <button
            type="button"
            className={`${ROW} w-full text-destructive-text`}
            onClick={() => {
              logout.mutate()
            }}
          >
            <LogOut className="size-[22px] shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span className={ROW_TEXT}>{t("nav.logout")}</span>
          </button>
        </li>
      </ul>
    </div>
  )
}

type NavItemIcon = typeof ExternalLink
