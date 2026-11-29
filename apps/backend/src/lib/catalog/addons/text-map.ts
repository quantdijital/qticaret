import { z } from "@medusajs/framework/zod"
import { ValidationError } from "../../errors"
import { isCleanText } from "../../security/text"
import { ADDON_HELP_MAX, ADDON_LABEL_MAX } from "./schema"
import type { StoredAddon } from "./schema"

/**
 * A product's add-on texts in another language (adr/0089 Ek C4 part 2):
 * each add-on's label and help, each choice's label, by the add-on's and
 * the choice's id. Only text: the add-ons, their kinds, rules and prices
 * stay the source's and are never taken from this map (or the client).
 */

export interface AddonTexts {
  label?: string | null | undefined
  help?: string | null | undefined
  choices?: Record<string, string | null> | undefined
}

export type AddonTextMap = Record<string, AddonTexts>

// Invisible and direction-changing characters disguise text in lists and e-mails
const FORMAT_CHARACTER = /\p{Cf}/u
const ID = /^[a-z0-9_-]{1,32}$/iu
// Never a key an object inherits; an addon id is a plain word of ours
const INHERITED = new Set(["__proto__", "constructor", "prototype"])

const line = (max: number, message: string) =>
  z
    .string()
    .trim()
    .refine((text) => text.length <= max && isCleanText(text) && !FORMAT_CHARACTER.test(text), {
      message,
    })
    .transform((text) => (text === "" ? null : text))
    .nullable()

const id = z
  .string()
  .refine((value) => ID.test(value) && !INHERITED.has(value), { message: "addons.id_invalid" })

/** The map a language write sends: at most the add-ons' and choices' texts. */
export const AddonTextsInput = z.record(
  id,
  z
    .object({
      label: line(ADDON_LABEL_MAX, "addons.label_invalid").optional(),
      help: line(ADDON_HELP_MAX, "addons.help_invalid").optional(),
      choices: z.record(id, line(ADDON_LABEL_MAX, "addons.label_invalid")).optional(),
    })
    .strict()
)

/**
 * The map as stored, held to the product's add-ons now: an add-on or a
 * choice the product does not have is refused by name, a text for a help
 * the add-on lacks is dropped (nothing to translate).
 */
export function addonTextMapOf(
  addons: readonly StoredAddon[],
  map: Readonly<AddonTextMap>
): AddonTextMap {
  const byId = new Map(addons.map((addon) => [addon.id, addon]))
  const stored: AddonTextMap = {}
  for (const [addonId, texts] of Object.entries(map)) {
    const addon = byId.get(addonId)
    if (!addon) {
      throw new ValidationError("translation.addon_unknown", { field: "addon_texts" })
    }
    const choiceIds = new Set(addon.kind === "choice" ? addon.choices.map((c) => c.id) : [])
    const choices = Object.entries(texts.choices ?? {})
    if (choices.some(([choiceId]) => !choiceIds.has(choiceId))) {
      throw new ValidationError("translation.addon_unknown", { field: "addon_texts" })
    }
    stored[addonId] = {
      label: texts.label ?? null,
      help: addon.help ? (texts.help ?? null) : null,
      ...(addon.kind === "choice" ? { choices: Object.fromEntries(choices) } : {}),
    }
  }
  return stored
}

/** A stored map read back: anything not of its shape is none. */
export function storedAddonTextMap(value: unknown): AddonTextMap {
  const parsed = AddonTextsInput.safeParse(value)
  return parsed.success ? parsed.data : {}
}

/** An add-on in another language: its texts may be missing (null), never filled from Turkish. */
export type LanguageAddon = Omit<StoredAddon, "label"> & {
  label: string | null
  choices?: { id: string; label: string | null; price: number }[]
}

/**
 * The add-ons in the language: every text the map's, null where it has
 * none (never the source's, K22); prices, rules and ids the source's.
 * `complete`: every label, help and choice label the source has is there.
 */
export function addonsInLanguage(
  addons: readonly StoredAddon[],
  map: Readonly<AddonTextMap>
): { addons: LanguageAddon[]; complete: boolean } {
  let complete = true
  const translated = addons.map((addon): LanguageAddon => {
    const texts = map[addon.id]
    const label = texts?.label ?? null
    const help = addon.help ? (texts?.help ?? null) : null
    complete &&= label !== null && (!addon.help || help !== null)
    if (addon.kind !== "choice") {
      return { ...addon, label, help }
    }
    const choices = addon.choices.map((choice) => {
      const choiceLabel = texts?.choices?.[choice.id] ?? null
      complete &&= choiceLabel !== null
      return { ...choice, label: choiceLabel }
    })
    return { ...addon, label, help, choices }
  })
  return { addons: translated, complete }
}
