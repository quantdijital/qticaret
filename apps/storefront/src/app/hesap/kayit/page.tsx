import type { Metadata } from "next"
import { awayIfSignedIn } from "@/lib/account/guard"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { authActions } from "@/lib/theme-actions"
import { authView, membershipTerms } from "@/lib/views/account"
import { legalDocument, legalPath } from "@/lib/views/legal"
import { theme } from "@/theme"
import { localeOf } from "@qticaret/ui/lib/locale"

export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("account.register_title"))
}

const INVITE = /^[\w.-]{1,200}$/

/**
 * `/hesap/kayit` (D8): a new account; the shop's membership text accepted
 * when it has one, its KVKK notice linked when published. `?davet=` is a migration invite (F14 G6): its key goes
 * with the form and the old shop's records come over at first sign-in.
 */
export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await requestT()
  await awayIfSignedIn()
  const [terms, privacy, query] = await Promise.all([
    membershipTerms(),
    legalDocument("privacy_notice"),
    searchParams,
  ])
  const invite =
    typeof query["davet"] === "string" && INVITE.test(query["davet"]) ? query["davet"] : null
  return (
    <theme.AuthPage
      t={t}
      actions={authActions}
      view={authView("register", {
        terms,
        invite,
        privacyPath: privacy ? legalPath("privacy_notice", localeOf(t)) : null,
        notice: invite ? t("account.notice_invited") : null,
      })}
    />
  )
}
