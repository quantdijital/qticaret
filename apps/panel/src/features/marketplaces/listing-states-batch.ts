import { useQuery } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"
import type { MarketplaceChannel } from "./channels"
import { listingsKeyOf } from "./listings-api"
import type { ProductListingState } from "./listings-api"

/** The route takes at most this many ids a call. */
export const STATES_PER_CALL = 200

type Fetch = (channel: MarketplaceChannel, ids: readonly string[]) => Promise<ProductListingState[]>

const fetchStates: Fetch = async (channel, ids) =>
  (
    await sdk.client.fetch<{ states: ProductListingState[] }>(
      `/admin/marketplaces/${channel}/listings/states`,
      { query: { product_ids: ids.join(",") } }
    )
  ).states

interface Waiting {
  ids: Set<string>
  resolvers: ((states: ReadonlyMap<string, ProductListingState>) => void)[]
  rejecters: ((error: unknown) => void)[]
}

/**
 * The badges of a list's rows asked in one call a channel: each row asks
 * for its product, the asks of one tick are gathered and sent together
 * (≤200 a call), and each row reads its own answer. A product never
 * listed is absent: its badge is none.
 */
export function createStatesBatcher(fetch: Fetch = fetchStates) {
  const waiting = new Map<MarketplaceChannel, Waiting>()
  const flush = async (channel: MarketplaceChannel) => {
    const batch = waiting.get(channel)
    waiting.delete(channel)
    if (!batch) {
      return
    }
    const ids = [...batch.ids]
    try {
      const chunks: string[][] = []
      for (let start = 0; start < ids.length; start += STATES_PER_CALL) {
        chunks.push(ids.slice(start, start + STATES_PER_CALL))
      }
      const answers = await Promise.all(chunks.map((chunk) => fetch(channel, chunk)))
      const byProduct = new Map(answers.flat().map((state) => [state.product_id, state]))
      batch.resolvers.forEach((resolve) => {
        resolve(byProduct)
      })
    } catch (error) {
      batch.rejecters.forEach((reject) => {
        reject(error)
      })
    }
  }
  return (channel: MarketplaceChannel, productId: string): Promise<ProductListingState | null> =>
    new Promise((resolve, reject) => {
      let batch = waiting.get(channel)
      if (!batch) {
        batch = { ids: new Set(), resolvers: [], rejecters: [] }
        waiting.set(channel, batch)
        setTimeout(() => void flush(channel), 0)
      }
      batch.ids.add(productId)
      batch.resolvers.push((states) => {
        resolve(states.get(productId) ?? null)
      })
      batch.rejecters.push(reject)
    })
}

const stateOf = createStatesBatcher()

/** One product's listing state on a channel; asked only while `enabled` (the channel's flag on). */
export function useListingState(channel: MarketplaceChannel, productId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...listingsKeyOf(channel), "state", productId],
    queryFn: () => stateOf(channel, productId),
    enabled,
    staleTime: 30_000,
  })
}
