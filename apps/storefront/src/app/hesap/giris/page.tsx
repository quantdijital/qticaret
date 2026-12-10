import type { Metadata } from "next"
import { ClaimInvite } from "@/components/ClaimInvite"
import { currentCustomer } from "@/lib/account/auth"
import { awayIfSignedIn } from "@/lib/account/guard"
import { safeNext } from "@/lib/account/errors"
import { inviteOf } from "@/lib/account/invite"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { authActions } from "@/lib/theme-actions"
import { authView } from "@/lib/views/account"
import { theme } from "@/theme"

export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("account.login_title"))
}

type Query = Record<string, string | string[] | undefined>

const NOTICES: Record<string, string> = {
  dogrulandi: "account.notice_verified",
  sifre: "account.notice_password_changed",
}

/**
 * `/hesap/giris` (D8): sign in; `?sonra=` the page to come back to.
 * `?davet=` is a migration invite for one who has an account here
 * already (F14 G6): its key goes with the form and the old shop's records
 * come over as they sign in; signed in already, they come over at once.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<Query> }) {
  const t = await requestT()
  const query = await searchParams
  const invite = inviteOf(query["davet"])
  if (invite && (await currentCustomer())) {
    return <ClaimInvite invite={invite} working={t("account.invite_claiming")} />
  }
  await awayIfSignedIn()
  const notice = Object.keys(NOTICES).find((key) => query[key] === "1")
  const next = typeof query["sonra"] === "string" ? safeNext(query["sonra"]) : null
  return (
    <theme.AuthPage
      t={t}
      actions={authActions}
      view={authView("login", {
        notice: notice
          ? t(NOTICES[notice] ?? "")
          : invite
            ? t("account.notice_invited_sign_in")
            : null,
        next,
        invite,
      })}
    />
  )
}
