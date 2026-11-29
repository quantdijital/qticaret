import { z } from "@medusajs/framework/zod"
import { TRANSLATION_STATUSES } from "../../lib/translations"
import { listingDescriptionDoc } from "../../lib/catalog/listing-description"
import { AddonTextsInput } from "../../lib/catalog/addons/text-map"
import { AdminUpdateContent } from "../admin/content/validators"
import { AdminUpdateLanding } from "../admin/landings/validators"
import { AdminPostProductCatalog } from "../admin/products/[id]/catalog/validators"

/**
 * The bodies of a language write (`?locale=en`, adr/0089 §6): the
 * translated fields with the Turkish save's own shapes and sizes, and the
 * review state the writer asks for. Fields that do not change by language
 * are refused before these run (`translation.field_not_translatable`).
 */
export const status = { translation_status: z.enum(TRANSLATION_STATUSES).optional() }

export const AdminTranslateContent = AdminUpdateContent.pick({
  title: true,
  body: true,
  excerpt: true,
  image_alt: true,
})
  .extend(status)
  .strict()

export const AdminTranslateLanding = AdminUpdateLanding.pick({ title: true, body: true })
  .extend(status)
  .strict()

export const AdminTranslateBrand = z
  .object({
    name: z.string().max(500).optional(),
    description: z.string().max(20_000).nullable().optional(),
    description_doc: listingDescriptionDoc.nullable().optional(),
    ...status,
  })
  .strict()
  // One description per save, as the Turkish save asks
  .refine((body) => body.description === undefined || body.description_doc === undefined, {
    message: "catalog.description_one_of",
    path: ["description_doc"],
  })

export const AdminTranslateProduct = AdminPostProductCatalog.pick({
  description_doc: true,
  summary_doc: true,
  badge: true,
})
  // C4 part 2: the add-ons' texts by id; their prices are never part of a translation
  .extend({ addon_texts: AddonTextsInput.nullable().optional(), ...status })
  .strict()

export type AdminTranslationBody = Record<string, unknown> & {
  translation_status?: (typeof TRANSLATION_STATUSES)[number]
}
