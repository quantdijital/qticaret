import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ExternalLink, LogOut, Search } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { INSET_PRESS_CLASS, InsetRow, InsetSection } from "@qticaret/admin-ui/patterns/inset-group"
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

/** A menu row: its name in the body's weight, what waits on it at the end. */
function Row({ icon, label, end }: { icon?: ReactNode; label: string; end?: ReactNode }) {
  return (
    <InsetRow leading={icon} chevron className="gap-3.5">
      <span className="min-w-0 flex-1 truncate text-base">{label}</span>
      {end}
    </InsetRow>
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
      <InsetSection>
        <Link to="/settings/security" className={INSET_PRESS_CLASS}>
          <InsetRow
            chevron
            leading={
              <Avatar className="size-12">
                <AvatarFallback className="bg-muted text-base font-semibold">
                  {initials(name)}
                </AvatarFallback>
              </Avatar>
            }
          >
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate text-[17px] font-medium">{name}</span>
              <span className="truncate text-sm text-muted-foreground">
                {[role, store].filter(Boolean).join(" · ")}
              </span>
            </span>
          </InsetRow>
        </Link>
      </InsetSection>
      {groups.map((group, index) => (
        <InsetSection
          key={group.title ?? `group-${String(index)}`}
          title={group.title ? t(group.title) : undefined}
        >
          {group.rows.map((item) => {
            const count = counts[item.key]
            return (
              <Link key={item.key} to={item.to} className={INSET_PRESS_CLASS}>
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
            )
          })}
          {index === 0 && storefront ? (
            <a
              href={storefront}
              target="_blank"
              rel="noopener noreferrer"
              className={INSET_PRESS_CLASS}
            >
              <Row icon={icon(ExternalLink)} label={t("topbar.viewStore")} />
            </a>
          ) : null}
        </InsetSection>
      ))}
      <InsetSection>
        <button
          type="button"
          className={`${INSET_PRESS_CLASS} text-destructive-text`}
          onClick={() => {
            logout.mutate()
          }}
        >
          <InsetRow
            className="gap-3.5"
            leading={
              <LogOut className="size-[22px] shrink-0" strokeWidth={1.6} aria-hidden="true" />
            }
          >
            <span className="min-w-0 flex-1 truncate text-base">{t("nav.logout")}</span>
          </InsetRow>
        </button>
      </InsetSection>
    </div>
  )
}

type NavItemIcon = typeof ExternalLink
