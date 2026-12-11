import { useEffect, useState } from "react"
import type { RefObject } from "react"

const LINES = '[data-sidebar="menu-button"], [data-sidebar="menu-sub-button"]'

/** How many of the menu's lines lie below the box's bottom edge, out of sight. */
export function countBelow(box: HTMLElement): number {
  const bottom = box.getBoundingClientRect().bottom
  return Array.from(box.querySelectorAll<HTMLElement>(LINES)).filter((line) => {
    const rect = line.getBoundingClientRect()
    // A line not drawn (a folded group) has no box
    return rect.height > 0 && rect.bottom > bottom + 1
  }).length
}

/**
 * The lines below the fold, kept current while the menu scrolls, resizes,
 * folds to icons (the sidebar's own state) or opens an item's pages.
 */
export function useBelow(box: RefObject<HTMLElement | null>): number {
  const [below, setBelow] = useState(0)
  useEffect(() => {
    const element = box.current
    if (!element) {
      return
    }
    let frame = 0
    const measure = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        setBelow(countBelow(element))
      })
    }
    measure()
    element.addEventListener("scroll", measure, { passive: true })
    window.addEventListener("resize", measure)
    const sidebar = element.closest('[data-slot="sidebar"]') ?? element
    sidebar.addEventListener("transitionend", measure)
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    resize?.observe(element)
    const change = new MutationObserver(measure)
    change.observe(sidebar, { childList: true, subtree: true, attributes: true })
    return () => {
      window.cancelAnimationFrame(frame)
      element.removeEventListener("scroll", measure)
      window.removeEventListener("resize", measure)
      sidebar.removeEventListener("transitionend", measure)
      resize?.disconnect()
      change.disconnect()
    }
  }, [box])
  return below
}
