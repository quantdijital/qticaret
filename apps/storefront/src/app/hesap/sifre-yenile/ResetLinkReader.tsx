"use client"

import { useRouter } from "next/navigation"
import { startTransition, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { holdResetLink } from "@/app/actions/reset-link"
import { resetLinkIn, type ResetLinkInAddress } from "@/lib/account/reset-link"

/**
 * The reset page's key from its address (`lib/account/reset-link.ts`):
 * the fragment, which the server never sees, goes to the page's own
 * cookie and the page draws again with it; an old link's query the page
 * already read. Either way the key leaves the address at once. Until the
 * fragment is read the page stays hidden, so a good link never flashes
 * "this link is dead".
 */
export function ResetLinkReader({ held, children }: { held: boolean; children: ReactNode }) {
  const router = useRouter()
  const [reading, setReading] = useState(!held)
  // Read once: the address is cleaned below, and Strict Mode runs an effect twice
  const found = useRef<ResetLinkInAddress | null>(null)

  useEffect(() => {
    found.current ??= resetLinkIn(window.location.href)
    const { link, from, clean } = found.current
    if (clean !== null) {
      window.history.replaceState(null, "", clean)
    }
    if (!link) {
      setReading(false)
      return
    }
    let live = true
    holdResetLink(link.token, link.email).then(
      (kept) => {
        if (!live) {
          return
        }
        startTransition(() => {
          if (kept && from === "fragment") {
            router.refresh()
          }
          setReading(false)
        })
      },
      () => {
        if (live) {
          setReading(false)
        }
      }
    )
    return () => {
      live = false
    }
  }, [router])

  return <div hidden={reading && !held}>{children}</div>
}
