import type { ILockingModule, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { ConflictError } from "../../lib/errors"
import type { RemoteAttribute } from "../../lib/marketplaces/types"
import { isLockBusy } from "../pricing/price-history"
import {
  cacheTrendyolAttributesWorkflow,
  marketplaceOf,
  refreshTrendyolCatalogWorkflow,
} from "./catalog"

type Container = Pick<MedusaContainer, "resolve">

/**
 * One catalogue refresh at a time per shop (security review O3): the
 * weekly job and the panel's button (as a background job) both hold this
 * key while they read Trendyol and write the cache. Held, the button is
 * answered 409 `marketplaces.refresh_running` and the job skips its week.
 */
export const CATALOG_LOCK = "marketplace-catalog:trendyol"
/** A whole run (the tree, the mapped attributes' four-minute budget) stays inside this. */
const CATALOG_LOCK_TTL_SECONDS = 15 * 60
/** The background job's wait for a button press that queued it and still holds the key. */
export const JOB_LOCK_WAIT_SECONDS = 10

export const CATALOG_REFRESH_JOB = "marketplaces.trendyol_catalog"

export const refreshBusy = (error: unknown): unknown =>
  isLockBusy(error) ? new ConflictError("marketplaces.refresh_running", { cause: error }) : error

const locking = (container: Container) => container.resolve<ILockingModule>(Modules.LOCKING)

/** The refresh run under the shop's catalogue key; held by another run, 409. */
export async function runTrendyolCatalogRefresh(
  container: Container,
  options: { waitSeconds?: number } = {}
) {
  try {
    return await locking(container).execute(
      CATALOG_LOCK,
      async () =>
        (
          await refreshTrendyolCatalogWorkflow(container as MedusaContainer).run({
            input: undefined,
          })
        ).result,
      { timeout: options.waitSeconds ?? 1, expire: CATALOG_LOCK_TTL_SECONDS }
    )
  } catch (error) {
    throw refreshBusy(error)
  }
}

const attributesKey = (remoteId: string) => `marketplace-attributes:trendyol:${remoteId}`

/**
 * A leaf's attributes read from Trendyol once however many ask together
 * (security review O1, single flight): the asks for one category wait on
 * its key, and each looks at the cache again once it holds it, so only
 * the first reads Trendyol. A list already cached is answered as it is.
 * Waiting too long is 409 `marketplaces.attributes_busy`.
 */
export async function fetchTrendyolAttributesOnce(
  container: Container,
  remoteId: string
): Promise<RemoteAttribute[]> {
  const cached = async () =>
    (await marketplaceOf(container).categoriesByRemoteId("trendyol", [remoteId])).get(remoteId)
      ?.attributes ?? null
  try {
    return await locking(container).execute(
      attributesKey(remoteId),
      async () => {
        const known = await cached()
        if (known) {
          return known
        }
        const { result } = await cacheTrendyolAttributesWorkflow(container as MedusaContainer).run({
          input: { remote_id: remoteId },
        })
        return result
      },
      { timeout: 30, expire: 60 }
    )
  } catch (error) {
    if (isLockBusy(error)) {
      throw new ConflictError("marketplaces.attributes_busy", { cause: error })
    }
    throw error
  }
}
