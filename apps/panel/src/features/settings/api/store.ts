import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { DEFAULT_STORE_NAME } from "@/features/dashboard/setup-steps"
import { SHOP_TOKENS_KEY } from "@/features/settings/api/shop-tokens"
import { sdk } from "@/lib/sdk"

// Medusa's own store record (name, currencies); our extra fields are the "store" settings section
const STORE_KEY = ["settings", "medusa-store"] as const

export const storeQuery = () =>
  queryOptions({
    queryKey: STORE_KEY,
    queryFn: async () => (await sdk.admin.store.list({ fields: "id,name" })).stores[0] ?? null,
    staleTime: 5 * 60_000,
  })

/**
 * The shop's name for the sidebar and the tab; undefined until it loads,
 * and while the store still carries the engine's placeholder name.
 */
export function useStoreName(): string | undefined {
  const { data } = useQuery(storeQuery())
  const name = data?.name.trim()
  return name === undefined || name === "" || name === DEFAULT_STORE_NAME ? undefined : name
}

export function useRenameStore() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      sdk.admin.store.update(id, { name }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: STORE_KEY })
      await client.invalidateQueries({ queryKey: ["dashboard"] })
      // `{mağaza_adı}` shows the name (adr/0048)
      await client.invalidateQueries({ queryKey: SHOP_TOKENS_KEY })
    },
  })
}
