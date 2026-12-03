import { useEffect, useState } from "react"
import { PREFILL_EVENT, clearHandedQuestion, peekHandedQuestion } from "./prefill"

export interface HandedQuestion {
  text: string
  /** New for every handed question: the composer is remounted with it as its draft. */
  key: number
}

/**
 * The question the side assistant handed to the chat (`prefill.ts`): read
 * when the page opens, and again when one is handed while it is open.
 * Peeked in the state's initializer (StrictMode runs it twice) and taken
 * out of storage in the effect, so a refresh does not bring it back.
 */
export function useHandedQuestion(): HandedQuestion | null {
  const [handed, setHanded] = useState<HandedQuestion | null>(() => {
    const text = peekHandedQuestion()
    return text === null ? null : { text, key: 1 }
  })
  useEffect(() => {
    clearHandedQuestion()
    const take = () => {
      const text = peekHandedQuestion()
      clearHandedQuestion()
      if (text !== null) {
        setHanded((previous) => ({ text, key: (previous?.key ?? 0) + 1 }))
      }
    }
    window.addEventListener(PREFILL_EVENT, take)
    return () => {
      window.removeEventListener(PREFILL_EVENT, take)
    }
  }, [])
  return handed
}
