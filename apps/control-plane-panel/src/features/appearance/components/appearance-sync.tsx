import { useQuery } from "@tanstack/react-query"
import { useEffect } from "react"
import { meQuery } from "@/features/auth/api"
import { publicAppearanceQuery } from "@/features/appearance/api"
import { setPersonalMode, setPlatformAppearance } from "@/lib/theme"

/**
 * On every page, signed in or not: paints the platform's saved look once
 * the API answers, and the signed-in member's own light or dark over it.
 * It never asks who is signed in itself (the route guard does); it reads
 * the answer when there is one.
 */
export function AppearanceSync() {
  const look = useQuery(publicAppearanceQuery()).data
  const me = useQuery({ ...meQuery(), enabled: false }).data
  useEffect(() => {
    if (look) {
      setPlatformAppearance(look)
    }
  }, [look])
  const personal = me?.color_mode ?? null
  useEffect(() => {
    setPersonalMode(personal)
  }, [personal])
  return null
}
