import { useCallback, useState } from "react"

const STORAGE_KEY = "qt.nav.open"

function read(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}")
    return value !== null && typeof value === "object" ? (value as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

/**
 * Which items with pages are folded out in the open menu: the lit one
 * unless the person folded it, any other once they opened it. Their
 * choice is kept on this device, as the menu's own open or folded state is.
 */
export function useOpenGroups(): [
  isOpen: (key: string, active: boolean) => boolean,
  setOpen: (key: string, open: boolean) => void,
] {
  const [chosen, setChosen] = useState(read)
  const isOpen = useCallback((key: string, active: boolean) => chosen[key] ?? active, [chosen])
  const setOpen = useCallback((key: string, open: boolean) => {
    setChosen((current) => {
      const next = { ...current, [key]: open }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // A private window without storage keeps it for this visit
      }
      return next
    })
  }, [])
  return [isOpen, setOpen]
}
