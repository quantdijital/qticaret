import { createHash } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { isProviderError } from "../../lib/errors"
import { excludedBy, googleFeedFormatter } from "../../lib/feeds"
import type { FeedShop } from "../../lib/feeds"
import type { GoogleApi } from "../../lib/google/client"
import { offerKeyOf, offersOf, productInputName, productInputOf } from "../../lib/google/merchant"
import type { MerchantSource } from "../../lib/google/merchant"
import type { MarketingSettings } from "../../modules/platform-settings/sections"
import type GoogleMerchantModuleService from "../../modules/google-merchant/service"
import type IntegrationCredentialsModuleService from "../../modules/integration-credentials/service"
import { catalogItems } from "../marketing/feed-catalog"

/** What one run sent, removed and saw refused. */
export interface SourceTally {
  sent: number
  removed: number
  failed: number
}

export interface SourceRun {
  container: Pick<MedusaContainer, "resolve">
  api: GoogleApi
  token: string
  merchantId: string
  storefrontUrl: string
  shop: FeedShop
  exclusions: MarketingSettings["feed_exclusions"]
  merchant: GoogleMerchantModuleService
  credentials: IntegrationCredentialsModuleService
  /** Every offer sent so far, by its key (all sources). */
  sent: ReadonlyMap<string, string>
  /** Calls this run may still make. */
  budget: number
}

const hashOf = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")

/**
 * The source's data source in Merchant Center: the stored one, else one
 * made now (only when `create`). One per source even when the schedule's
 * run and the panel's start together.
 */
async function dataSourceOf(
  run: SourceRun,
  source: MerchantSource,
  create: boolean
): Promise<string | null> {
  return run.container
    .resolve(Modules.LOCKING)
    .execute(`google:merchant-${source.settingsKey.replace(/_/g, "-")}`, async () => {
      const settings = (await run.credentials.read("google"))?.settings ?? {}
      const stored = settings[source.settingsKey]
      if (typeof stored === "string") {
        return stored
      }
      if (!create) {
        return null
      }
      const created = await run.api.createDataSource(run.token, run.merchantId, source)
      const draft = await run.credentials.draft("google", {
        settings: { ...settings, [source.settingsKey]: created },
      })
      await run.credentials.store(draft, null, null)
      return created
    })
}

/**
 * Sends one market's items (F10 M13, docs/24 C9): the Google feed's own
 * items in that language, each only when it changed since it was last
 * sent, and removes those no longer listed. A closed source (`open`
 * false) lists nothing: what it sent before is removed, and no data
 * source is made for it. An item Google refuses is counted and left; a
 * refusal of the account or Google out of reach throws.
 */
export async function syncMerchantSource(
  run: SourceRun,
  source: MerchantSource,
  open: boolean
): Promise<SourceTally & { calls: number }> {
  const tally = { sent: 0, removed: 0, failed: 0, calls: 0 }
  const sent = offersOf(source, run.sent)
  if (!open && sent.size === 0) {
    return tally
  }
  const dataSource = await dataSourceOf(run, source, open)
  if (dataSource === null) {
    return tally
  }
  // What the Google feed lists, as it says it: its exclusions and the shop's shipping too
  const items = open
    ? (
        await catalogItems(
          run.container as MedusaContainer,
          run.storefrontUrl,
          source.locale,
          source.currency
        )
      ).filter(
        (item) => googleFeedFormatter.accepts(item) && !excludedBy(item, run.exclusions.google)
      )
    : []
  for (const item of items) {
    const productInput = productInputOf(item, run.shop, source)
    const hash = hashOf(productInput)
    if (sent.get(item.id) === hash || tally.calls >= run.budget) {
      continue
    }
    tally.calls += 1
    try {
      await run.api.insertProduct(run.token, run.merchantId, dataSource, productInput)
      await run.merchant.recordOffer(offerKeyOf(source, item.id), hash)
      tally.sent += 1
    } catch (error) {
      // Google refused this item's values: the next run tries it again
      if (isProviderError(error) && error.providerCode === "INVALID_ARGUMENT") {
        tally.failed += 1
        continue
      }
      throw error
    }
  }
  const listed = new Set(items.map((item) => item.id))
  const gone = [...sent.keys()].filter((offerId) => !listed.has(offerId))
  for (const offerId of gone.slice(0, Math.max(0, run.budget - tally.calls))) {
    try {
      await run.api.deleteProduct(
        run.token,
        productInputName(run.merchantId, offerId, source),
        dataSource
      )
    } catch (error) {
      if (!(isProviderError(error) && error.providerCode === "NOT_FOUND")) {
        throw error
      }
    }
    await run.merchant.forgetOffers([offerKeyOf(source, offerId)])
    tally.calls += 1
    tally.removed += 1
  }
  return tally
}
