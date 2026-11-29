import "server-only"
import { cookies } from "next/headers"
import { clearOwnCookie, cookieName, setOwnCookie } from "@/lib/security/cookies"
import { decodeResetLink, encodeResetLink } from "./reset-link"
import type { ResetLink } from "./reset-link"

/**
 * A reset link's key, handed from the address's fragment (which the server
 * never sees) to the page: kept in our own httpOnly cookie for as long as
 * the key itself lives (Medusa's reset token: a quarter of an hour).
 */
const RESET_COOKIE = () => cookieName("qt_reset")
const KEY_LIFETIME = 15 * 60

export async function holdResetLinkCookie(link: ResetLink): Promise<void> {
  await setOwnCookie(RESET_COOKIE(), encodeResetLink(link), KEY_LIFETIME)
}

export async function heldResetLink(): Promise<ResetLink | null> {
  return decodeResetLink((await cookies()).get(RESET_COOKIE())?.value)
}

/** Once the password is set, the key is nothing to keep. */
export async function forgetResetLink(): Promise<void> {
  await clearOwnCookie(RESET_COOKIE())
}
