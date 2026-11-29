import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { forgetResolutionsStep } from "../seo/steps/forget-resolutions"
import { writeTranslationStep } from "./steps/write-translation"
import type { WriteTranslationInput } from "./steps/write-translation"

/**
 * Saves a record's texts in another language (adr/0089, docs/24 C4): a
 * blog post's, a landing page's, a brand's, a product's own texts. The
 * Turkish (source) row and its links are never touched; slugs are the
 * URL registry's (C3). `actor` names the writer: there is no default.
 *
 * A row approved, edited or sent back moves the record through the index
 * gate (docs/24 C8): cached resolve answers (its hreflang, its own
 * page's robots) are forgotten at once and the sitemap waits for its next
 * refresh.
 */
export const saveTranslationWorkflow = createWorkflow(
  "translations-save-translation",
  (input: WriteTranslationInput) => {
    const written = writeTranslationStep(input)
    forgetResolutionsStep()
    return new WorkflowResponse(written)
  }
)
