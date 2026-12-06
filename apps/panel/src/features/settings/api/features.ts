import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

/**
 * A feature flag (adr/0012): tenant flags the shop turns on and off,
 * platform flags come with the plan, package flags the package grants and
 * the shop then turns on and off itself (adr/0085 Ek 2026-12-06).
 */
export interface FeatureState {
  key: string
  default: boolean
  owner: "tenant" | "platform" | "package"
  /** In force: for a package flag, its grant and the shop's switch both on. */
  enabled: boolean
  /** Whether the package grants it (true for tenant flags); older answers leave it out. */
  granted?: boolean
}

/**
 * Flags only the owner switches (backend `permission-rules.ts` OWNER_ONLY):
 * the AI ones that send words out, spend the shop's credits or connect
 * paid services (adr/0071 §10, adr/0077 §7, adr/0079 §8, adr/0085 Ek 2026-12-06).
 */
export const OWNER_ONLY_FLAGS: readonly string[] = [
  "ai.reviews",
  "ai.assistant",
  "ai.storefront_search",
  "ai.platform_credits",
  "ai.own_keys",
]

/**
 * Why a flag's switch is locked: the platform's word, not in the package,
 * or the owner's alone while someone else is signed in; null: theirs to switch.
 */
export type FeatureLock = "platform" | "not_in_package" | "owner_only" | null

export function featureLock(
  feature: Pick<FeatureState, "key" | "owner" | "granted">,
  isOwner = true
): FeatureLock {
  if (feature.owner === "platform") {
    return "platform"
  }
  if (feature.owner === "package" && feature.granted !== true) {
    return "not_in_package"
  }
  return !isOwner && OWNER_ONLY_FLAGS.includes(feature.key) ? "owner_only" : null
}

const FEATURES_KEY = ["settings", "features"] as const

export const featuresQuery = () =>
  queryOptions({
    queryKey: FEATURES_KEY,
    queryFn: async () =>
      (await sdk.client.fetch<{ features: FeatureState[] }>("/admin/features")).features,
  })

export function useSetFeature() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ key, enabled }: { key: string; enabled: boolean }) =>
      sdk.client.fetch<{ feature: FeatureState }>(`/admin/features/${encodeURIComponent(key)}`, {
        method: "POST",
        body: { enabled },
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: FEATURES_KEY })
    },
  })
}

/** Whether a tenant flag is on; false while loading or unknown. */
export function useFeature(key: string): boolean {
  const { data } = useQuery(featuresQuery())
  return data?.find((feature) => feature.key === key)?.enabled ?? false
}

/** Whether a flag is on, for many keys at once; false while loading or unknown. */
export function useFeatureLookup(): (key: string) => boolean {
  const { data } = useQuery(featuresQuery())
  return (key) => data?.find((feature) => feature.key === key)?.enabled ?? false
}

/** A tenant flag's state; undefined while it loads (a badge waits rather than says "off"). */
export function useFeatureState(key: string): boolean | undefined {
  const { data } = useQuery(featuresQuery())
  return data ? (data.find((feature) => feature.key === key)?.enabled ?? false) : undefined
}
