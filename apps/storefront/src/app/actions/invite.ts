"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { CLAIM_NOTICE, claimInvite, inviteOf } from "@/lib/account/invite"
import { sessionToken } from "@/lib/account/session"
import { requestLocale } from "@/lib/i18n/request"
import { routeTo } from "@qticaret/ui/routes"

/**
 * A signed-in customer opened their migration invite (`?davet=` on the
 * sign-in or sign-up page): the old shop's orders, reviews and addresses
 * claimed for this account (the backend checks the key is theirs), then
 * the account page says whether it worked. Signed out or no key: the
 * account page (its guard sends to sign in), nothing claimed.
 */
export async function claimInviteAction(key: string): Promise<never> {
  const locale = await requestLocale()
  const account = routeTo("account", locale)
  const invite = inviteOf(key)
  const token = await sessionToken()
  if (!invite || !token) {
    redirect(account)
  }
  const taken = await claimInvite(invite, token)
  revalidatePath("/", "layout")
  redirect(`${account}?davet=${taken ? CLAIM_NOTICE.taken : CLAIM_NOTICE.failed}`)
}
