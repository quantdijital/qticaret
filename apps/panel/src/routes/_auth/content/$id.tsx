import { createFileRoute } from "@tanstack/react-router"
import { languageSearchSchema } from "@/features/translations/locales"
import { ContentEntryPage } from "@/features/content/pages/content-entry-page"

export const Route = createFileRoute("/_auth/content/$id")({
  // docs/24 C6: `?lang=en` opens the English form
  validateSearch: languageSearchSchema,
  component: ContentEntryPage,
})
