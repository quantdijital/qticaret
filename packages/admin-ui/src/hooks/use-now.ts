import { useEffect, useState } from "react"

/**
 * The current time, moved every `everyMs` while `live` (a run's elapsed
 * time ticking): the number changes, nothing else moves. Off, it is the
 * moment the component last drew (the first tick comes `everyMs` later).
 */
export function useNow(live: boolean, everyMs = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!live) {
      return undefined
    }
    const timer = window.setInterval(() => {
      setNow(new Date())
    }, everyMs)
    return () => {
      window.clearInterval(timer)
    }
  }, [live, everyMs])
  return now
}
