import type { NextRequest, NextResponse } from "next/server"
import { LANDING_COOKIE, landingCookieValue, landingOf } from "../cart/landing"

/** The visit's first landing (F11.2): kept for its first cart, nothing of the person. */
export function setLandingCookie(
  request: NextRequest,
  response: NextResponse,
  { production, isPageView }: { production: boolean; isPageView: boolean }
): void {
  const landingName = production ? `__Host-${LANDING_COOKIE}` : LANDING_COOKIE
  if (
    isPageView &&
    !request.cookies.has(landingName) &&
    !request.headers.has("next-router-prefetch")
  ) {
    const landing = landingOf(new URL(request.url), request.headers.get("referer"))
    const value = landing ? landingCookieValue(landing) : null
    if (value) {
      response.cookies.set(landingName, value, {
        httpOnly: true,
        secure: production,
        sameSite: "lax",
        path: "/",
      })
    }
  }
}
