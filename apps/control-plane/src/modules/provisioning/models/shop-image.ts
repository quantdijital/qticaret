import { model } from "@medusajs/framework/utils"

/**
 * What a shop runs (F16, adr/0091 §5): its backend's and its storefront's
 * image as asked for (`*_image`, digest-pinned in production) and as the
 * host holds it (`*_image_id`, `sha256:`), the release the backend image
 * carries, and the images it ran before its last upgrade (`previous_*`:
 * the rollback's target; emptied by a rollback, one step back only).
 * Written by the `record_images` step from what its containers run, never
 * from a request. One row per shop. No secret.
 */
export const ProvisioningShopImage = model
  .define("provisioning_shop_image", {
    id: model.id({ prefix: "pimg" }).primaryKey(),
    tenant_id: model.text(),
    backend_image: model.text(),
    backend_image_id: model.text(),
    storefront_image: model.text(),
    storefront_image_id: model.text(),
    version: model.text().nullable(),
    commit: model.text().nullable(),
    /** When the shop was last started on these images. */
    started_at: model.dateTime(),
    /** The run that last started it on them. */
    run_id: model.text().nullable(),
    previous_backend_image: model.text().nullable(),
    previous_backend_image_id: model.text().nullable(),
    previous_storefront_image: model.text().nullable(),
    previous_storefront_image_id: model.text().nullable(),
    previous_version: model.text().nullable(),
    previous_commit: model.text().nullable(),
  })
  .indexes([{ on: ["tenant_id"], unique: true, where: "deleted_at IS NULL" }])
