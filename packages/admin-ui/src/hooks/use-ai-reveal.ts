import { useEffect, useState } from "react"
import { prefersReducedMotion } from "../lib/ai-reveal"

/** What the person does that says "show me all of it now". */
const SKIP_EVENTS = ["wheel", "touchmove", "pointerdown", "keydown"] as const

/**
 * Whether a fresh answer (`key`, the newest one; none: nothing fresh) is
 * still coming in: `false` at once under reduced motion, and from the first
 * scroll, click, touch or key on. A newer answer starts over.
 */
export function useAiReveal(key: string | null): boolean {
  const [skipped, setSkipped] = useState<string | null>(null)
  const revealing = key !== null && skipped !== key && !prefersReducedMotion()
  useEffect(() => {
    if (!revealing) {
      return
    }
    const skip = () => {
      setSkipped(key)
    }
    for (const name of SKIP_EVENTS) {
      window.addEventListener(name, skip, { passive: true, capture: true })
    }
    return () => {
      for (const name of SKIP_EVENTS) {
        window.removeEventListener(name, skip, { capture: true })
      }
    }
  }, [revealing, key])
  return revealing
}

/**
 * From which message on a list is fresh (its replies come in with the
 * reveal): what was there when it was first drawn is history. `head` names
 * the conversation (its first message): another one is history again.
 * `landed`: drawn just as its first answer landed, that answer is fresh.
 */
export function useFreshFrom(count: number, head: string | undefined, landed = false): number {
  const [base, setBase] = useState(() => ({
    head,
    from: landed ? Math.max(0, count - 1) : count,
  }))
  if (head !== base.head) {
    // Another conversation: all of it is history. The first messages of this one: as they were.
    const from = base.head === undefined ? base.from : count
    setBase({ head, from })
    return from
  }
  if (count < base.from) {
    // Started over ("Yeni sohbet"): what comes next is fresh
    setBase({ head, from: count })
    return count
  }
  return base.from
}
