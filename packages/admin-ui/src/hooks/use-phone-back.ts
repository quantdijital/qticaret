import { createContext, useContext } from "react"
import type { PageHeaderProps } from "../patterns/page-header-parts"

export type PhoneBack = NonNullable<PageHeaderProps["back"]>

/**
 * Where a page under a section goes back to on a phone when it names no
 * back of its own: a layout of sections (Ayarlar) provides its list here,
 * so each section's screen is pushed from it, its back link in the top bar
 * (spec §4), and no picker of the sections stands over its title.
 */
export const PhoneBackContext = createContext<PhoneBack | undefined>(undefined)

export function usePhoneBack(): PhoneBack | undefined {
  return useContext(PhoneBackContext)
}
