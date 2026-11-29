import { ValidationError } from "../../lib/errors"
import { programOf } from "../../lib/booking/program"
import type { ProgramTextsType } from "../../lib/booking/program-language"
import { BOOKING_MODULE } from "../../modules/booking"
import { POPUPS_MODULE } from "../../modules/popups"
import type { TranslationTarget } from "./target"
import { has } from "./targets-listing"

/**
 * The language rows of storefront pop-ups and of a dated product's
 * program (adr/0089 Ek C4 part 2). The
 * bodies are already shaped and cleaned by the Turkish save's schemas
 * (one clean line, a few lines, a safe link); here only what the fields
 * say together is checked, as the Turkish save checks it.
 */

const textOrNull = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null

/** A pop-up's texts and button in the language; a newsletter pop-up's button never links. */
export const POPUP: TranslationTarget = {
  model: "popup",
  module: POPUPS_MODULE,
  plural: "Popups",
  unknown: "popups.unknown",
  // Non-null structure the row never shows; it is never listed, so never live by itself
  carry: ["name", "type", "pages"],
  prepare: (_container, values, { source, row }) => {
    if (!row && textOrNull(values["title"]) === null) {
      throw new ValidationError("popups.text_invalid", { field: "title" })
    }
    if (source["type"] === "newsletter" && textOrNull(values["button_href"]) !== null) {
      throw new ValidationError("popups.button_link_not_allowed", { field: "button_href" })
    }
    const columns: Record<string, unknown> = {}
    for (const field of ["title", "body", "image_alt", "button_label", "button_href"]) {
      if (has(values, field)) {
        columns[field] = textOrNull(values[field])
      }
    }
    if (columns["title"] === null) {
      throw new ValidationError("popups.text_invalid", { field: "title" })
    }
    return Promise.resolve(columns)
  },
}

/** Refuses a language program whose steps are not the Turkish program's, one by one. */
export function assertProgramSteps(source: Record<string, unknown>, texts: unknown): void {
  const steps = (texts as ProgramTextsType | null | undefined)?.steps ?? []
  if (steps.length > 0 && steps.length !== (programOf(source["program"])?.steps.length ?? 0)) {
    throw new ValidationError("translation.item_unknown", { field: "program" })
  }
}

/**
 * A dated product's program texts in the language (adr/0078): one per
 * step of the Turkish program, in its order; the unit, pictures and tags
 * stay the source's. No steps clears it.
 */
export const BOOKABLE: TranslationTarget = {
  model: "bookable",
  module: BOOKING_MODULE,
  plural: "Bookables",
  unknown: "catalog.product_unknown",
  // Non-null structure; its index counts source rows only, and a language row never has slots
  carry: ["product_id"],
  prepare: (_container, values, { source }) => {
    if (!has(values, "program")) {
      return Promise.resolve({})
    }
    assertProgramSteps(source, values["program"])
    const texts = values["program"] as ProgramTextsType | null
    return Promise.resolve({ program: texts && texts.steps.length > 0 ? texts : null })
  },
}
