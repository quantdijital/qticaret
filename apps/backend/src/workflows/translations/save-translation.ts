import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { writeTranslationStep } from "./steps/write-translation"
import type { WriteTranslationInput } from "./steps/write-translation"

/**
 * Saves a record's texts in another language (adr/0089, docs/24 C4): a
 * blog post's, a landing page's, a brand's, a product's own texts. The
 * Turkish (source) row and its links are never touched; slugs are the
 * URL registry's (C3). `actor` names the writer: there is no default.
 */
export const saveTranslationWorkflow = createWorkflow(
  "translations-save-translation",
  (input: WriteTranslationInput) => new WorkflowResponse(writeTranslationStep(input))
)
