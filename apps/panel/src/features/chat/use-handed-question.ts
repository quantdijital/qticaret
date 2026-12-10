import { useEffect, useState } from "react"
import { useCurrentUser } from "@/features/auth/api/me"
import { PREFILL_EVENT, clearHandedQuestion, peekHandedQuestion } from "./prefill"

export interface HandedQuestion {
  text: string
  /** New for every handed question: the composer is remounted with it as its draft. */
  key: number
}

/**
 * The question the side assistant handed to the chat (`prefill.ts`): read
 * when the page opens, and again when one is handed while it is open;
 * only one this staff member handed. Peeked in the state's initializer
 * (StrictMode runs it twice) and taken out of storage in the effect, so a
 * refresh does not bring it back.
 */
export function useHandedQuestion(): HandedQuestion | null {
  const userId = useCurrentUser()?.id ?? null
  const [handed, setHanded] = useState<HandedQuestion | null>(() => {
    const text = peekHandedQuestion(userId)
    return text === null ? null : { text, key: 1 }
  })
  // The person read only after the page opened: the question waiting is peeked now
  const [reader, setReader] = useState(userId)
  if (userId !== reader) {
    setReader(userId)
    const text = handed === null ? peekHandedQuestion(userId) : null
    if (text !== null) {
      setHanded({ text, key: 1 })
    }
  }
  useEffect(() => {
    // Not known yet: left in storage until the person is
    if (userId === null) {
      return undefined
    }
    clearHandedQuestion()
    const take = () => {
      const text = peekHandedQuestion(userId)
      clearHandedQuestion()
      if (text !== null) {
        setHanded((previous) => ({ text, key: (previous?.key ?? 0) + 1 }))
      }
    }
    window.addEventListener(PREFILL_EVENT, take)
    return () => {
      window.removeEventListener(PREFILL_EVENT, take)
    }
  }, [userId])
  return handed
}
