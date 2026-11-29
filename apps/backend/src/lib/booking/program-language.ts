import { z } from "@medusajs/framework/zod"
import { ALT_MAX } from "../media"
import { PROGRAM_LIMITS, programBody, programLine } from "./program"
import type { ProgramType } from "./program"

/**
 * A dated product's program in another language (adr/0078, adr/0089 Ek C4
 * part 2): each step's label, title, text and picture alt, in the source's
 * order, one per step. The unit, pictures and tags stay the source's; a
 * language program whose steps no longer match the source's in number is
 * none (a step added in Turkish has no text yet), never padded with Turkish.
 */

const optionalLine = (max: number) =>
  programLine(max)
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : (value ?? null)))

export const ProgramStepTexts = z
  .object({
    label: optionalLine(PROGRAM_LIMITS.label),
    title: programLine(PROGRAM_LIMITS.title).min(1, { message: "booking.program_title_required" }),
    body: programBody.optional().transform((value) => value ?? null),
    image_alt: optionalLine(ALT_MAX),
  })
  .strict()

/** What a language write sends as `program`: the steps' texts only. */
export const ProgramTexts = z
  .object({
    steps: z
      .array(ProgramStepTexts)
      .max(PROGRAM_LIMITS.steps, { message: "booking.program_too_long" }),
  })
  .strict()
export type ProgramTextsType = z.infer<typeof ProgramTexts>

/** A stored language program read back; one not of its shape is none. */
export function programTextsOf(stored: unknown): ProgramTextsType | null {
  if (stored === null || stored === undefined) {
    return null
  }
  const parsed = ProgramTexts.safeParse(stored)
  return parsed.success && parsed.data.steps.length > 0 ? parsed.data : null
}

/**
 * The source program in the language: its structure with the language's
 * texts, a picture's alt the language's (none where it has none, never
 * the library's Turkish alt). Null when the step counts differ.
 */
export function programInLanguage(
  source: ProgramType,
  texts: ProgramTextsType | null
): ProgramType | null {
  if (texts?.steps.length !== source.steps.length) {
    return null
  }
  return {
    unit: source.unit,
    steps: source.steps.map((step, index) => {
      const own = texts.steps[index]
      return {
        ...step,
        label: own?.label ?? null,
        title: own?.title ?? "",
        body: own?.body ?? null,
        image: step.image ? { url: step.image.url, alt: own?.image_alt ?? null } : null,
      }
    }),
  }
}
