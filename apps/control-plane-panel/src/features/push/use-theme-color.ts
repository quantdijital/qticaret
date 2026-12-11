import { useEffect } from "react"

const SELECTOR = 'meta[name="theme-color"]'
const HEX_COLOR = /^#[0-9a-f]{6}$/i

/**
 * The phone's bar above the installed panel takes the platform's brand
 * colour as the owner saved it (adr/0094 Ek 2026-12-11; the shop panel's
 * use-theme-color.ts): index.html and the static manifest carry the
 * default violet until the look is read.
 */
export function useThemeColor(color: string | null | undefined) {
  useEffect(() => {
    if (!color || !HEX_COLOR.test(color)) {
      return
    }
    const meta = document.head.querySelector<HTMLMetaElement>(SELECTOR)
    if (meta) {
      meta.content = color
    }
  }, [color])
}
