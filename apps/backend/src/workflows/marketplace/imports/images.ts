import type { MedusaContainer } from "@medusajs/framework/types"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { isLocalEnv, parseEnv } from "../../../lib/env"
import { errorSummary, logger } from "../../../lib/logging"
import { suggestedAlts } from "../../../lib/media"
import { FetchPace } from "../../../lib/migration/fetch-pace"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { setProductAltsWorkflow } from "../../media/workflows"
import { ImageRefused, inTurns, storeImage } from "../../migration/images"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A new product's pictures from the marketplace (adr/0092 Ek 2026-12-03
 * §4), through the move's own downloader: the SSRF rules (public addresses
 * only, every redirect checked again), the upload's size and type checks,
 * cleaned (no EXIF), stored and registered with the media pipeline, an alt
 * text from the title. A picture refused is named (the item's warning and
 * an issue), never the product's failure. Only after the product is made:
 * a product that failed fetched nothing.
 */

/** Pictures a product takes at most (Trendyol keeps eight, N11 twelve). */
const IMAGES_MAX = 12

/**
 * The fake marketplace's origin, reached directly on a developer's machine
 * or in a test (the pictures it lists are its own); never elsewhere.
 */
export function fakeImageOrigin(channel: MarketplaceChannelName): string | undefined {
  const env = parseEnv()
  if (!isLocalEnv(env)) {
    return undefined
  }
  const base = channel === "trendyol" ? env.TRENDYOL_BASE_URL : env.N11_BASE_URL
  return base ? new URL(base).origin : undefined
}

export interface ImageOutcome {
  stored: number
  /** Each refused picture's reason (`migration.image_…`). */
  refused: string[]
}

export async function attachImages(
  container: Container,
  channel: MarketplaceChannelName,
  product: { id: string; title: string },
  urls: readonly string[],
  pace: FetchPace = new FetchPace()
): Promise<ImageOutcome> {
  const wanted = [...new Set(urls)].slice(0, IMAGES_MAX)
  if (wanted.length === 0) {
    return { stored: 0, refused: [] }
  }
  const fake = fakeImageOrigin(channel)
  const outcomes = await inTurns(wanted, async (url) => {
    try {
      return { asset: await storeImage(container, url, fake, { pace }) }
    } catch (error) {
      if (error instanceof ImageRefused) {
        return { key: error.key }
      }
      // An unexpected failure is the picture's, not the product's
      logger.warn({ event: "marketplaces.import_image_failed", channel, err: errorSummary(error) })
      return { key: "migration.image_not_accepted" }
    }
  })
  const stored = outcomes.flatMap((each) => ("asset" in each ? [each.asset] : []))
  const refused = outcomes.flatMap((each) => ("key" in each ? [each.key] : []))
  if (stored.length === 0) {
    return { stored: 0, refused }
  }
  await updateProductsWorkflow(container as MedusaContainer).run({
    input: {
      selector: { id: product.id },
      update: {
        images: stored.map((asset) => ({ url: asset.url })),
        thumbnail: stored[0]?.url ?? null,
      },
    },
  })
  const alts = suggestedAlts({
    title: product.title,
    images: stored.map(() => ({ variantIds: [] })),
    variantValues: new Map(),
  })
  try {
    await setProductAltsWorkflow(container as MedusaContainer).run({
      input: {
        product_id: product.id,
        alts: stored.map((asset, place) => ({ id: asset.id, alt: alts[place] ?? null })),
      },
    })
  } catch (error) {
    // The pictures are there; an alt text not written is filled from the title later
    logger.warn({ event: "marketplaces.import_alt_failed", channel, err: errorSummary(error) })
  }
  return { stored: stored.length, refused }
}
