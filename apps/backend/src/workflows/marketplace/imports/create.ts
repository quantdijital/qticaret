import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { vatRateOf } from "../../../lib/catalog-sheet"
import { isPlanLimitError } from "../../../lib/errors"
import { errorSummary, logger } from "../../../lib/logging"
import { descriptionOf } from "../../../lib/migration/description"
import type { FetchPace } from "../../../lib/migration/fetch-pace"
import { handleCandidates, sheetOf } from "../../../lib/marketplaces/import/sheet"
import { withOurQuantities } from "../../../lib/marketplaces/import/stock-check"
import type { ImportOptions, ImportWarning } from "../../../lib/marketplaces/import/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { setProductCatalogWorkflow } from "../../catalog/set-product-catalog"
import { planImport } from "../../catalog/import/plan"
import { productSnapshot, setContentBaseline } from "./baseline"
import { importReferences } from "../../catalog/import/references"
import { attachImages } from "./images"
import {
  ItemFailure,
  keptSalePrice,
  kurus,
  listPriceNotKept,
  payloadOf,
  remoteStateOf,
} from "./outcome"
import type { ItemOutcome } from "./outcome"
import type { ItemRow } from "./runs"
import { itemVariants } from "./runs"
import { sellsFrom } from "./stock-ours"
import { brandFor, categoryFor } from "./taxonomy"
import type { Taxonomy } from "./taxonomy"
import { importMarketplaceProductWorkflow } from "./workflows"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A remote product made ours (adr/0092 Ek 2026-12-03 §4): its brand and
 * category found or made, a free handle, the catalog import's own sheet,
 * plan and workflow (the product, its variants, prices, stock), its
 * listings adopted in the same run; then its pictures through the guarded
 * downloader and its description as a document. A code that met ours is
 * left off ("create anyway" on a conflict); a picture or a description not
 * kept is a warning, never the product's failure.
 */

export interface WorkContext {
  container: Container
  channel: MarketplaceChannelName
  options: ImportOptions
  taxonomy: Taxonomy
  pace: FetchPace
  job_id: string | null
  actor_id: string | null
  at: Date
}

/** The first handle no product of ours holds. */
async function freeHandle(container: Container, candidates: readonly string[]) {
  const taken = await container
    .resolve(Modules.PRODUCT)
    .listProducts({ handle: [...candidates] }, { select: ["handle"] })
  const held = new Set(taken.map((row) => row.handle))
  return candidates.find((handle) => !held.has(handle)) ?? null
}

const vatCell = (rates: readonly (number | null)[]): string | null => {
  const rate = rates.find((each) => each !== null && Number.isFinite(each) && each >= 0)
  return rate === undefined || rate === null ? null : String(rate)
}

export async function createFromItem(work: WorkContext, item: ItemRow): Promise<ItemOutcome> {
  const { container, channel, options } = work
  const payload = payloadOf(item.payload)
  const variants = itemVariants(item.variants)
  if (variants.length === 0) {
    throw new ItemFailure("create_failed")
  }
  const warnings = new Set<ImportWarning>()
  const brand = await brandFor(container, work.taxonomy, payload.brand)
  if (brand?.created) warnings.add("brand_created")
  const category = await categoryFor(container, work.taxonomy, payload.category)
  if (category?.created) warnings.add("category_created")
  const handle = await freeHandle(container, handleCandidates(item.title, item.remote_key))
  if (!handle) {
    throw new ItemFailure("handle_taken", [...warnings])
  }
  const description = payload.description ? descriptionOf(payload.description) : null
  if (description?.cut) warnings.add("description_trimmed")
  const built = sheetOf({
    title: item.title,
    description: description?.text ?? null,
    variants,
    options,
    handle,
    brandHandle: brand?.handle ?? null,
    categoryHandle: category?.handle ?? null,
    vat: vatCell(variants.map((each) => each.vat_rate)),
    // A code that met ours stays ours, whatever the scan called the item (review D1)
    dropMatchedCodes: true,
  })
  built.warnings.forEach((each) => warnings.add(each))
  const { sheet } = built
  const refs = await importReferences(container as MedusaContainer, [sheet])
  // A KDV rate the shop does not keep: the product takes the default
  if (sheet.fields.vat && !vatRateOf(sheet.fields.vat, refs.vatRates).ok) {
    delete sheet.fields.vat
  }
  // No warehouse to count it in: the product comes without its stock, and says so
  if (!refs.shop.locationId && sheet.variants.some((each) => each.stock !== undefined)) {
    for (const variant of sheet.variants) {
      delete variant.stock
    }
    warnings.add("stock_skipped")
  }
  // A stock code another product holds as its SKU is not written again here
  for (const variant of sheet.variants) {
    if (variant.sku && refs.skus.has(variant.sku.toLowerCase())) {
      delete variant.sku
      warnings.add("codes_dropped")
    }
  }
  // Our stock is the marketplace's only when written where the channel sells from;
  // else the listings wait for the shop's choice (review C1, C2)
  const stocked =
    options.import_stock &&
    !warnings.has("stock_skipped") &&
    (await sellsFrom(container, channel, refs.shop.locationId))
  const adopted = variants.flatMap((variant, rank) => (variant.listing_key ? [rank] : []))
  if (!stocked && adopted.length > 0) {
    warnings.add("stock_mismatch")
  }
  if (
    options.keep_marketplace_prices &&
    variants.some((variant) => variant.listing_key && listPriceNotKept(variant))
  ) {
    warnings.add("list_price_not_kept")
  }
  // No key there to link a listing by: the product is ours, the listing stays the marketplace's
  if (adopted.length < variants.length) {
    warnings.add("listing_unlinked")
  }
  const { plan, problems } = planImport(sheet, refs)
  if (!plan) {
    const keys = problems.map((problem) => problem.key)
    logger.warn({ event: "marketplaces.import_plan_refused", channel, item: item.id, keys })
    throw new ItemFailure(
      keys.includes("catalog_import.handle_exists") ? "handle_taken" : "create_failed",
      [...warnings]
    )
  }
  plan.product = {
    ...plan.product,
    metadata: {
      marketplace_import: { channel, group_key: item.remote_key.slice(0, 200) },
      ...(Object.keys(payload.attributes).length > 0
        ? { marketplace_attributes: payload.attributes }
        : {}),
    },
  }
  let productId: string
  let listingIds: string[]
  try {
    const { result } = await importMarketplaceProductWorkflow(container as MedusaContainer).run({
      input: {
        plan,
        location_id: refs.shop.locationId,
        job_id: work.job_id,
        actor_id: work.actor_id,
        adopt: {
          channel,
          at: work.at,
          listings: variants.flatMap((variant, rank) =>
            variant.listing_key
              ? [
                  {
                    variant_id: null,
                    rank,
                    remote_key: variant.listing_key,
                    barcode: variant.barcode,
                    remote_listing_id: variant.remote_listing_id,
                    remote_group_id: item.remote_key,
                    remote_state: remoteStateOf(item.remote_state),
                    keep_sale_price: options.keep_marketplace_prices
                      ? keptSalePrice(variant.sale_price)
                      : null,
                    keep_list_price: kurus(variant.list_price),
                    hold: !stocked,
                  },
                ]
              : []
          ),
        },
      },
    })
    productId = result.product_id
    listingIds = result.listing_ids
  } catch (error) {
    if (isPlanLimitError(error)) {
      throw new ItemFailure("plan_limit", [...warnings])
    }
    logger.warn({
      event: "marketplaces.import_create_failed",
      channel,
      item: item.id,
      err: errorSummary(error),
    })
    throw new ItemFailure("create_failed", [...warnings])
  }
  // The product is made: from here nothing fails the item (a retry would make it twice)
  // As made, before the import's own pictures and description: the content baseline's base (D1)
  const made = await productSnapshot(container, productId).catch(() => null)
  try {
    const images = await attachImages(
      container,
      channel,
      { id: productId, title: item.title },
      payload.images,
      work.pace
    )
    if (images.refused.length > 0) warnings.add("image_failed")
  } catch (error) {
    logger.warn({
      event: "marketplaces.import_images_failed",
      channel,
      item: item.id,
      err: errorSummary(error),
    })
    warnings.add("image_failed")
  }
  if (description?.doc) {
    try {
      await setProductCatalogWorkflow(container as MedusaContainer).run({
        input: { product_id: productId, description_doc: description.doc },
      })
    } catch (error) {
      // The plain text is on the product already
      logger.warn({
        event: "marketplaces.import_description_failed",
        channel,
        item: item.id,
        err: errorSummary(error),
      })
      warnings.add("description_trimmed")
    }
  }
  // The marketplace's content made ours is no change of ours (walk defect 1)
  try {
    await setContentBaseline(container, productId, listingIds, made)
  } catch (error) {
    logger.warn({
      event: "marketplaces.import_baseline_failed",
      channel,
      item: item.id,
      err: errorSummary(error),
    })
  }
  return {
    product_id: productId,
    warnings: [...warnings],
    variants: withOurQuantities(
      variants,
      new Map(adopted.map((rank) => [rank, stocked ? (variants[rank]?.quantity ?? 0) : 0]))
    ),
  }
}
