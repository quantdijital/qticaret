import type { Metadata } from "next"
import { heldResetLink } from "@/lib/account/reset-cookie"
import { resetLinkOf } from "@/lib/account/reset-link"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { authActions } from "@/lib/theme-actions"
import { authView } from "@/lib/views/account"
import { theme } from "@/theme"
import { ResetLinkReader } from "./ResetLinkReader"

export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("account.reset_title"))
}

/**
 * `/hesap/sifre-yenile#token=&email=` (D8): the reset e-mail's link; the
 * new password goes with the link's key (a quarter of an hour long). The
 * key comes after `#` and reaches the page through its own cookie
 * (`ResetLinkReader`); a link mailed before carried it in the query, still
 * read here first.
 */
export default async function ResetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await requestT()
  const query = await searchParams
  const legacy = resetLinkOf(
    new URLSearchParams(
      Object.entries(query).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string"
      )
    )
  )
  const link = legacy ?? (await heldResetLink())
  const token = link?.token ?? null
  return (
    <ResetLinkReader held={token !== null}>
      <theme.AuthPage
        t={t}
        actions={authActions}
        view={authView("reset", {
          token,
          email: link?.email ?? null,
          notice: token ? null : t("account.reset_link_invalid"),
        })}
      />
    </ResetLinkReader>
  )
}
