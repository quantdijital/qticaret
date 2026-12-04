"use client"

import { useEffect, useRef } from "react"
import { claimInviteAction } from "@/app/actions/invite"

/**
 * A signed-in customer on an invite's link: the claim runs once, as a
 * server action (a POST the framework checks for its origin, never a
 * page view's side effect), and the account page says how it went. Only
 * a line for a screen reader while it runs.
 */
export function ClaimInvite({ invite, working }: { invite: string; working: string }) {
  const sent = useRef(false)
  useEffect(() => {
    if (!sent.current) {
      sent.current = true
      void claimInviteAction(invite)
    }
  }, [invite])
  return (
    <p role="status" className="sr-only">
      {working}
    </p>
  )
}
