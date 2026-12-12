import { useEffect, useLayoutEffect, useRef, useState } from "react"

/** Further from the foot than this, the thread is being read: "En alta in" shows. */
const AWAY_PX = 240

interface ThreadScrollState {
  /** The open conversation (null: a new chat): a change is a new thread, opened at its foot. */
  threadKey: string | null
  /** The messages drawn so far. */
  count: number
  /** A turn is on its way in this thread. */
  pending: boolean
  failed: boolean
  /** The live steps the turn on its way has shown: a new one is followed down, if at the foot. */
  steps?: number
}

const toBottom = (box: HTMLElement) => {
  box.scrollTop = box.scrollHeight
}

/**
 * Where the thread stands, as a chat does it: a conversation opens at its
 * foot; the person's words and "Düşünüyor…" are followed down; a reply that
 * lands is read from its top (the question above it at the box's top
 * edge) rather than from its last line. Nothing moves while the person is
 * reading older messages, except on their own send. Returns the ref for
 * the scrolling box, whether its foot is out of sight and a way back to it.
 */
export function useThreadScroll({
  threadKey,
  count,
  pending,
  failed,
  steps = 0,
}: ThreadScrollState) {
  const box = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)
  // A turn went out from this page: its answer is shown from its start
  const awaiting = useRef(false)
  const seen = useRef<{ key: string | null; count: number; steps: number } | null>(null)

  useLayoutEffect(() => {
    const element = box.current
    if (!element) {
      return
    }
    const last = seen.current
    seen.current = { key: threadKey, count, steps }
    // A new live step alone: followed only by a person still at the foot, not one reading above
    const stepOnly =
      pending && last?.key === threadKey && last.count === count && last.steps !== steps
    if (stepOnly && element.scrollHeight - element.scrollTop - element.clientHeight > AWAY_PX) {
      return
    }
    if (pending || failed) {
      awaiting.current = pending
      toBottom(element)
      return
    }
    const grew = last !== null && (last.key !== threadKey || count > last.count)
    if (awaiting.current && grew) {
      awaiting.current = false
      const asked = [...element.querySelectorAll<HTMLElement>("[data-chat-user]")].at(-1)
      if (asked) {
        const top = asked.getBoundingClientRect().top - element.getBoundingClientRect().top
        // A short reply fits: the foot; a long one: its question at the top, read downwards
        if (element.scrollHeight - (element.scrollTop + top) > element.clientHeight) {
          element.scrollTop += top - 16
          return
        }
      }
      toBottom(element)
      return
    }
    if (last?.key !== threadKey || (last.count === 0 && count > 0)) {
      // A new chat is a welcome read from its top; a conversation opens at its foot
      if (threadKey === null && count === 0) {
        element.scrollTop = 0
      } else {
        toBottom(element)
      }
    }
  }, [threadKey, count, pending, failed, steps])

  useEffect(() => {
    const element = box.current
    if (!element) {
      return undefined
    }
    const update = () => {
      setAway(element.scrollHeight - element.scrollTop - element.clientHeight > AWAY_PX)
    }
    update()
    element.addEventListener("scroll", update, { passive: true })
    return () => {
      element.removeEventListener("scroll", update)
    }
  }, [threadKey, count])

  return {
    ref: box,
    away,
    toBottom: () => {
      const element = box.current
      element?.scrollTo({ top: element.scrollHeight, behavior: "smooth" })
    },
  }
}
