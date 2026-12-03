import { useCallback, useState } from "react"
import { useStaff } from "@/features/auth/api/staff"
import { storedOf } from "./api"
import { layoutOf, storedLayoutSchema } from "./parts"
import type { ProductLayout } from "./parts"

/**
 * The product page as one person laid it out for themselves ("Sayfayı
 * düzenle" → "Yalnız benim için"): a whole layout of the same shape as the
 * shop's, used over it while it exists. Kept per person in this browser
 * (keyed by the staff member's id), as the product list's options are;
 * without storage it lasts this visit only. None: the shop's layout.
 */
const STORE = "qt.panel.products.layout.v1"

const keyFor = (person: string) => `${STORE}:${person}`

/** Reads what was stored: an unreadable value is no layout of one's own. */
export function parsePersonal(raw: unknown): ProductLayout | null {
  return storedLayoutSchema.safeParse(raw).success ? layoutOf(raw) : null
}

export function readPersonal(person: string): ProductLayout | null {
  try {
    const raw = window.localStorage.getItem(keyFor(person))
    return raw ? parsePersonal(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function writePersonal(person: string, layout: ProductLayout | null) {
  try {
    if (layout) {
      window.localStorage.setItem(keyFor(person), JSON.stringify(storedOf(layout)))
    } else {
      window.localStorage.removeItem(keyFor(person))
    }
  } catch {
    // No storage (a private window, blocked site data): kept for this visit only
  }
}

/**
 * The signed-in person's own layout and its setter (null drops it). Until
 * the staff answer is in there is no one to keep it for: none, and nothing
 * is kept.
 */
export function usePersonalLayout(): [ProductLayout | null, (next: ProductLayout | null) => void] {
  const person = useStaff()?.user_id ?? null
  const [state, setState] = useState<{ person: string | null; layout: ProductLayout | null }>(
    () => ({ person, layout: person ? readPersonal(person) : null })
  )
  // Someone else signed in (or the staff answer arrived): their own layout
  const current = state.person === person ? state.layout : person ? readPersonal(person) : null
  if (state.person !== person) {
    setState({ person, layout: current })
  }
  const set = useCallback(
    (next: ProductLayout | null) => {
      if (person) {
        writePersonal(person, next)
      }
      setState({ person, layout: next })
    },
    [person]
  )
  return [current, set]
}
