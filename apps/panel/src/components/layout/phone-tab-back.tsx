import { useRouterState } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { PhoneBackContext } from "@qticaret/admin-ui/hooks/use-phone-back"
import { phoneTabBack } from "./mobile-tabs"

/**
 * Gives every screen its default way back on a phone. A page naming its
 * own back (an order to Siparişler) and a section's layout (Ayarlar) say
 * better. Read by `PageHeader` on a phone only.
 */
export function PhoneTabBack({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const found = phoneTabBack(pathname)
  const back = found ? { to: found.to, label: t(found.label) } : undefined
  return <PhoneBackContext.Provider value={back}>{children}</PhoneBackContext.Provider>
}
