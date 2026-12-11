import { useEffect } from "react"

const SELECTOR = 'meta[name="theme-color"]'
const HEX_COLOR = /^#[0-9a-f]{6}$/i

/**
 * The phone's bar above the panel takes the shop's brand colour, as the
 * installed panel's manifest does (adr/0094 §2): index.html carries the
 * platform's until the appearance is read.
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
