import type { MedusaContainer } from "@medusajs/framework/types"
import type { ProgramType } from "../../lib/booking/program"
import { programInLanguage, programTextsOf } from "../../lib/booking/program-language"
import { servedTranslations } from "../translations/store-reads"

/**
 * A dated product's program in another language (adr/0089 Ek C4 part 2):
 * the source's steps with the approved row's texts; null when there is no
 * such row or its steps no longer match the source's (never Turkish).
 */
export async function programInLocale(
  container: Pick<MedusaContainer, "resolve">,
  bookableId: string,
  source: ProgramType,
  locale: string
): Promise<ProgramType | null> {
  if (!bookableId) {
    return null
  }
  const served = await servedTranslations(
    container,
    "bookable",
    [{ id: bookableId, program: source }],
    locale,
    { select: ["program", "translation_status"] }
  )
  return programInLanguage(source, programTextsOf(served.get(bookableId)?.["program"]))
}
