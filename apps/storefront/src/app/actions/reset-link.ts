"use server"

import { holdResetLinkCookie } from "@/lib/account/reset-cookie"
import { resetLinkOf } from "@/lib/account/reset-link"

/**
 * The reset page's key, read from the address's fragment in the browser:
 * kept in the visitor's own cookie so the page draws its form with it. A
 * malformed key is not kept (the page then says the link is dead).
 */
export async function holdResetLink(token: unknown, email: unknown): Promise<boolean> {
  if (typeof token !== "string" || (email !== null && typeof email !== "string")) {
    return false
  }
  const link = resetLinkOf(new URLSearchParams(email ? { token, email } : { token }))
  if (!link) {
    return false
  }
  await holdResetLinkCookie(link)
  return true
}
