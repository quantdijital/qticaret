import { useEffect } from "react"

const SELECTOR = 'meta[name="theme-color"]'
const HEX_COLOR = /^#[0-9a-f]{6}$/i
// A phone's bars are the panel's own (spec §9): its status bar matches them, not the brand
const PHONE = "(max-width: 767px)"

/**
 * The installed panel's title bar on a computer takes the shop's brand
 * colour, as its manifest does (adr/0094 §2). On a phone the status bar
 * follows the app bar's tone instead: index.html carries one colour for a
 * light screen and one for a dark one, and they are left as they are.
 */
export function useThemeColor(color: string | null | undefined) {
  useEffect(() => {
    if (!color || !HEX_COLOR.test(color)) {
      return
    }
    if (typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches) {
      return
    }
    for (const meta of document.head.querySelectorAll<HTMLMetaElement>(SELECTOR)) {
      meta.content = color
    }
  }, [color])
}
