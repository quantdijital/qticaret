import { useLayoutEffect, useRef } from "react"

/**
 * Keeps the welcome's light (docs/18 §4.4) on what it stands behind: the
 * element marked `data-ai-light-anchor` (the box on a wide screen, the
 * greeting on a phone). Its centre and width go to the light as
 * `--ai-light-x/y/w` (and `--ai-light-room`, the way to the nearer side); they follow resizes, the welcome filling in and
 * scrolling. Once the chat is no longer new the last place stays, so the
 * light fades where it was.
 */
export function useWelcomeLight(fresh: boolean) {
  const light = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = light.current
    const room = el?.parentElement
    if (!fresh || !el || !room) {
      return undefined
    }
    const anchor = room.querySelector<HTMLElement>("[data-ai-light-anchor]")
    if (!anchor) {
      return undefined
    }
    const place = () => {
      const a = anchor.getBoundingClientRect()
      const r = room.getBoundingClientRect()
      el.style.setProperty("--ai-light-x", `${String(a.left + a.width / 2 - r.left)}px`)
      el.style.setProperty("--ai-light-y", `${String(a.top + a.height / 2 - r.top)}px`)
      el.style.setProperty("--ai-light-w", `${String(a.width)}px`)
      // The room to the nearer side: the light fades out before it, never cut by the edge
      const side = Math.min(a.left + a.width / 2 - r.left, r.right - (a.left + a.width / 2))
      el.style.setProperty("--ai-light-room", `${String(Math.max(side, 0))}px`)
    }
    place()
    room.addEventListener("scroll", place, { capture: true, passive: true })
    if (typeof ResizeObserver === "undefined") {
      return () => {
        room.removeEventListener("scroll", place, { capture: true })
      }
    }
    const watch = new ResizeObserver(place)
    watch.observe(room)
    // The welcome's own height moves the anchor (the lists arriving)
    if (anchor.parentElement) {
      watch.observe(anchor.parentElement)
    }
    return () => {
      watch.disconnect()
      room.removeEventListener("scroll", place, { capture: true })
    }
  }, [fresh])
  return light
}
