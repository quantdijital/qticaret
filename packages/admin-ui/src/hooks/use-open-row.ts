import { useNavigate, useSearch } from "@tanstack/react-router"
import { useCallback, useState } from "react"

/**
 * The row open in place in a list, kept in the address under `param`
 * (`?charge=chg_1`): a link, a reload or the back button opens it again.
 * Opening one closes the last (one at a time); the address is replaced,
 * not pushed, and the page does not scroll. The route's search schema must
 * let `param` through.
 */
export function useOpenRow(param: string): [string | null, (key: string | null) => void] {
  // Any page's search: the package knows no app's routes, only the key it writes
  const search: unknown = useSearch({ strict: false })
  const navigate = useNavigate()
  const value =
    typeof search === "object" && search !== null && param in search
      ? (search as Record<string, unknown>)[param]
      : null
  const asked = typeof value === "string" && value !== "" ? value : null
  const [open, setOpen] = useState(asked)
  // The address moved on its own (back button, a link): the row follows it
  const [seen, setSeen] = useState(asked)
  if (asked !== seen) {
    setSeen(asked)
    setOpen(asked)
  }
  const change = useCallback(
    (key: string | null) => {
      setOpen(key)
      void navigate({
        to: ".",
        search: (previous: Record<string, unknown>) => ({ ...previous, [param]: key ?? undefined }),
        replace: true,
        resetScroll: false,
      })
    },
    [navigate, param]
  )
  return [open, change]
}
