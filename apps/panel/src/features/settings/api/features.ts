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

/** Why a flag's switch is locked: the platform's word, or not in the package; null: the shop's. */
export type FeatureLock = "platform" | "not_in_package" | null

export function featureLock(feature: Pick<FeatureState, "owner" | "granted">): FeatureLock {
  if (feature.owner === "platform") {
    return "platform"
  }
  return feature.owner === "package" && feature.granted !== true ? "not_in_package" : null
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
