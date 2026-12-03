import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { isAskable } from "./questions"

/**
 * A question asked by a link (`/chat?q=sales_down`, the dashboard's
 * "Sohbette sor"): on a new chat its words from the closed list are sent
 * once, shown in the thread like any question. `onAsked` takes the key out
 * of the address at once, so neither a refresh, the back button nor a
 * second render (StrictMode) sends it again. An unknown key, or one
 * arriving on a saved conversation, is dropped unsent.
 */
export function useAskFromAddress(
  ask: string | undefined,
  openId: string | null,
  send: (question: string) => void,
  onAsked: () => void
) {
  const { t } = useTranslation()
  const asked = useRef(false)
  useEffect(() => {
    if (ask === undefined) {
      return
    }
    onAsked()
    if (openId !== null || asked.current || !isAskable(ask)) {
      return
    }
    asked.current = true
    send(t(`ai.chat.asks.${ask}`))
    // On the key's arrival only: `send` and `onAsked` are new every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, openId])
}
