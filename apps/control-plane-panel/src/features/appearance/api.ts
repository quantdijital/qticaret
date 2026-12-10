import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { CP_APPEARANCE_PATHS } from "@qticaret/types/control-plane"
import type {
  CpAppearanceImage,
  CpAppearanceImageKind,
  CpAppearanceResponse,
  CpAppearanceSettings,
} from "@qticaret/types/control-plane"
import { ME_KEY } from "@/features/auth/api"
import type { Me } from "@/features/auth/api"
import { ApiError, api } from "@/lib/api"
import { setPersonalMode, setPlatformAppearance } from "@/lib/theme"

export const PUBLIC_APPEARANCE_KEY = ["appearance", "public"] as const
export const APPEARANCE_KEY = ["appearance", "settings"] as const

/** The platform's look, without a session: the sign-in page paints it too. */
export const publicAppearanceQuery = () =>
  queryOptions({
    queryKey: PUBLIC_APPEARANCE_KEY,
    queryFn: async () =>
      (await api<{ appearance: CpAppearanceSettings }>(CP_APPEARANCE_PATHS.public)).appearance,
    staleTime: 5 * 60_000,
    retry: false,
  })

/** The look with when and by whom it was saved (every member). */
export const appearanceQuery = () =>
  queryOptions({
    queryKey: APPEARANCE_KEY,
    queryFn: () => api<CpAppearanceResponse>(CP_APPEARANCE_PATHS.settings),
  })

/** The owner saves the look; every page repaints in it at once. */
export function useSaveAppearance() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (settings: CpAppearanceSettings) =>
      api<CpAppearanceResponse>(CP_APPEARANCE_PATHS.settings, { method: "POST", body: settings }),
    onSuccess: (answer) => {
      client.setQueryData(APPEARANCE_KEY, answer)
      client.setQueryData(PUBLIC_APPEARANCE_KEY, answer.appearance)
      setPlatformAppearance(answer.appearance)
    },
  })
}

/**
 * A logo or the site icon, its bytes as the body (the control plane tells
 * its type by them): kept, not yet chosen. Not through `api`: it would
 * send the body as JSON.
 */
export async function uploadAppearanceImage(
  kind: CpAppearanceImageKind,
  file: File
): Promise<CpAppearanceImage> {
  const response = await fetch(`${CP_APPEARANCE_PATHS.uploads}/${kind}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      accept: "application/json",
      "content-type": file.type || "application/octet-stream",
    },
    body: file,
  })
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!response.ok || !body?.["image"]) {
    const message = typeof body?.["message"] === "string" ? body["message"] : ""
    const type = typeof body?.["type"] === "string" ? body["type"] : null
    throw new ApiError(response.status, message, type)
  }
  return body["image"] as CpAppearanceImage
}

/** One's own light, dark or system; null follows the platform's. */
export function useSaveColorMode() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (mode: Me["color_mode"]) =>
      (
        await api<{ color_mode: Me["color_mode"] }>("/admin/cp/me/preferences", {
          method: "POST",
          body: { color_mode: mode },
        })
      ).color_mode,
    onSuccess: (mode) => {
      client.setQueryData<Me>(ME_KEY, (me) => (me ? { ...me, color_mode: mode } : me))
      setPersonalMode(mode)
    },
  })
}
