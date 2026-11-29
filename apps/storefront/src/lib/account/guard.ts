import "server-only"
import { redirect } from "next/navigation"
import { currentCustomer } from "./auth"
import type { StoreCustomer } from "./auth"
import { routeTo } from "@qticaret/ui/routes"
import { requestLocale } from "@/lib/i18n/request"

/** The signed-in customer, or the way to sign in and come back here. */
export async function requireCustomer(here: string): Promise<StoreCustomer> {
  const locale = await requestLocale()
  const customer = await currentCustomer()
  if (!customer) {
    redirect(`${routeTo("accountLogin", locale)}?sonra=${encodeURIComponent(here)}`)
  }
  return customer
}

/** A signed-in customer has no use for the sign-in pages: to the account. */
export async function awayIfSignedIn(): Promise<void> {
  const locale = await requestLocale()
  if (await currentCustomer()) {
    redirect(routeTo("account", locale))
  }
}
