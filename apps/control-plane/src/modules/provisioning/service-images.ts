import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
} from "@medusajs/framework/utils"
import { ProvisioningReads } from "./service-reads"

/** An image as asked for and as the host holds it (lib/provisioning `ImageRef`). */
export interface RecordedImage {
  ref: string
  id: string
}

export interface RecordedRelease {
  backend: RecordedImage
  storefront: RecordedImage
  version: string | null
  commit: string | null
}

/** What a shop runs and ran before its last upgrade (F16, models/shop-image.ts). */
export interface ShopImagesView {
  tenant_id: string
  current: RecordedRelease
  /** The rollback's target; null before an upgrade and after a rollback. */
  previous: RecordedRelease | null
  started_at: Date
  run_id: string | null
}

export interface RecordImagesInput {
  tenant_id: string
  run_id: string
  /** What its containers run now, with the backend image's release. */
  running: RecordedRelease
}

/**
 * How the record moved: its first, the same images started again, an
 * upgrade (the old ones kept as `previous`), or a rollback (back on
 * `previous`, which is emptied: one step back only, no ping-pong).
 */
export type ImagesChange = "first" | "same" | "upgraded" | "rolled_back"

interface Row {
  id: string
  tenant_id: string
  backend_image: string
  backend_image_id: string
  storefront_image: string
  storefront_image_id: string
  version: string | null
  commit: string | null
  started_at: Date
  run_id: string | null
  previous_backend_image: string | null
  previous_backend_image_id: string | null
  previous_storefront_image: string | null
  previous_storefront_image_id: string | null
  previous_version: string | null
  previous_commit: string | null
}

/** The row a create or an update returned. */
function written(row: Row | undefined): Row {
  if (!row) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "provisioning.images_not_recorded")
  }
  return row
}

const sameIds = (a: RecordedRelease, b: RecordedRelease | null): boolean =>
  b !== null && a.backend.id === b.backend.id && a.storefront.id === b.storefront.id

function viewOf(row: Row): ShopImagesView {
  const previous =
    row.previous_backend_image &&
    row.previous_backend_image_id &&
    row.previous_storefront_image &&
    row.previous_storefront_image_id
      ? {
          backend: { ref: row.previous_backend_image, id: row.previous_backend_image_id },
          storefront: { ref: row.previous_storefront_image, id: row.previous_storefront_image_id },
          version: row.previous_version,
          commit: row.previous_commit,
        }
      : null
  return {
    tenant_id: row.tenant_id,
    current: {
      backend: { ref: row.backend_image, id: row.backend_image_id },
      storefront: { ref: row.storefront_image, id: row.storefront_image_id },
      version: row.version,
      commit: row.commit,
    },
    previous,
    started_at: row.started_at,
    run_id: row.run_id,
  }
}

const columnsOf = (release: RecordedRelease) => ({
  backend_image: release.backend.ref,
  backend_image_id: release.backend.id,
  storefront_image: release.storefront.ref,
  storefront_image_id: release.storefront.id,
  version: release.version,
  commit: release.commit,
})

const previousOf = (release: RecordedRelease | null) => ({
  previous_backend_image: release?.backend.ref ?? null,
  previous_backend_image_id: release?.backend.id ?? null,
  previous_storefront_image: release?.storefront.ref ?? null,
  previous_storefront_image_id: release?.storefront.id ?? null,
  previous_version: release?.version ?? null,
  previous_commit: release?.commit ?? null,
})

/** The shops' image records (F16): read by the steps and the shop's page, written by `record_images`. */
export class ProvisioningImages extends ProvisioningReads {
  @InjectManager()
  async imagesOf(
    tenantId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ShopImagesView | null> {
    const [row] = (await this.listProvisioningShopImages(
      { tenant_id: tenantId },
      { take: 1 },
      sharedContext
    )) as Row[]
    return row ? viewOf(row) : null
  }

  /** The shop's record moved to what it runs now (see `ImagesChange`). */
  @InjectTransactionManager()
  async recordImages(
    input: RecordImagesInput,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ change: ImagesChange; images: ShopImagesView }> {
    const [row] = (await this.listProvisioningShopImages(
      { tenant_id: input.tenant_id },
      { take: 1 },
      sharedContext
    )) as Row[]
    const started = { started_at: new Date(), run_id: input.run_id }
    if (!row) {
      const [made] = (await this.createProvisioningShopImages(
        [
          {
            tenant_id: input.tenant_id,
            ...columnsOf(input.running),
            ...previousOf(null),
            ...started,
          },
        ],
        sharedContext
      )) as Row[]
      return { change: "first", images: viewOf(written(made)) }
    }
    const was = viewOf(row)
    let change: ImagesChange
    let update: Record<string, unknown>
    if (sameIds(input.running, was.current)) {
      change = "same"
      // The references as first recorded, the release as read now
      update = { version: input.running.version, commit: input.running.commit }
    } else if (sameIds(input.running, was.previous)) {
      change = "rolled_back"
      update = { ...columnsOf(input.running), ...previousOf(null) }
    } else {
      change = "upgraded"
      update = { ...columnsOf(input.running), ...previousOf(was.current) }
    }
    const [saved] = (await this.updateProvisioningShopImages(
      [{ id: row.id, ...update, ...started }],
      sharedContext
    )) as Row[]
    return { change, images: viewOf(written(saved)) }
  }
}
