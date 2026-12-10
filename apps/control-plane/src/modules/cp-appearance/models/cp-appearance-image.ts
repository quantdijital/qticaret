import { model } from "@medusajs/framework/utils"
import { CP_APPEARANCE_IMAGE_KINDS, SUPPORT_IMAGE_TYPES } from "@qticaret/types/control-plane"

/**
 * A logo or the site icon (adr/0061 Ek 2026-12-10), drawn again before it
 * was kept (lib/appearance/images.ts). Kept in this database, as support
 * images are: the control plane has no file storage and needs none for a
 * few small pictures. Its bytes are the `data` column, which the migration
 * adds (`bytea`) and only the module's own statements read. One not named
 * by the appearance is pending: dropped when replaced, or after a day.
 */
export const CpAppearanceImage = model.define("cp_appearance_image", {
  id: model.id({ prefix: "cpimg" }).primaryKey(),
  kind: model.enum([...CP_APPEARANCE_IMAGE_KINDS]),
  mime_type: model.enum([...SUPPORT_IMAGE_TYPES]),
  size: model.number(),
  width: model.number(),
  height: model.number(),
  uploaded_by: model.text(),
})
