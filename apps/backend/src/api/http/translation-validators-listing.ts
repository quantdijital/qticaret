import { z } from "@medusajs/framework/zod"
import { listingDescriptionDoc } from "../../lib/catalog/listing-description"
import { ALT_MAX } from "../../lib/media"
import { isCleanText } from "../../lib/security/text"
import { AdminUpdatePopup } from "../admin/popups/validators"
import { status } from "./translation-validators"
import { ProgramTexts } from "../../lib/booking/program-language"

/**
 * Language write bodies (`?locale=en`, adr/0089 Ek C4 part 2) of a blog's
 * terms and authors and the catalog's own texts: the Turkish save's shapes
 * and sizes; the texts are cleaned in the workflow as the Turkish save's.
 */

// One description per save: the plain text or the document, as the Turkish save asks
const oneDescription = (body: { description?: unknown; description_doc?: unknown }) =>
  body.description === undefined || body.description_doc === undefined
const oneOf = { message: "catalog.description_one_of", path: ["description_doc"] }

const alt = z
  .string()
  .trim()
  .max(ALT_MAX)
  .refine((value) => isCleanText(value), { message: "media.alt_invalid" })
  .nullable()
  .transform((value) => (value === "" ? null : value))
  .optional()

export const AdminTranslateTerm = z
  .object({
    name: z.string().max(1000).optional(),
    description: z.string().max(5000).nullable().optional(),
    description_doc: listingDescriptionDoc.nullable().optional(),
    ...status,
  })
  .strict()
  .refine(oneDescription, oneOf)

export const AdminTranslateAuthor = z
  .object({
    job_title: z.string().max(1000).nullable().optional(),
    bio: z.string().max(10_000).nullable().optional(),
    ...status,
  })
  .strict()

export const AdminTranslateCollection = z
  .object({
    description: z
      .string()
      .max(20_000)
      .refine((value) => isCleanText(value.replace(/[\r\n\t]/g, " ")), {
        message: "catalog.collection_description_invalid",
      })
      .nullable()
      .optional(),
    description_doc: listingDescriptionDoc.nullable().optional(),
    image_alt: alt,
    ...status,
  })
  .strict()
  .refine(oneDescription, oneOf)

export const AdminTranslateCategoryDescription = z
  .object({ description_doc: listingDescriptionDoc.nullable().optional(), ...status })
  .strict()

export const AdminTranslateCategoryImage = z.object({ alt, ...status }).strict()

/** An admin read of one record that may name a language (`?locale=en`); nothing else. */
export const AdminTranslationLocaleQuery = z
  .object({ locale: z.string().max(16).optional() })
  .strict()

/** A pop-up's texts and button in the language (adr/0080), as the Turkish save shapes them. */
export const AdminTranslatePopup = AdminUpdatePopup.pick({
  title: true,
  body: true,
  image_alt: true,
  button_label: true,
  button_href: true,
})
  .extend(status)
  .strict()

/** A dated product's program texts in the language (adr/0078): one per Turkish step. */
export const AdminTranslateProgram = z
  .object({ program: ProgramTexts.nullable().optional(), ...status })
  .strict()
