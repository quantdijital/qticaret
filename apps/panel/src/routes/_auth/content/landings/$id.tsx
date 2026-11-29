import { createFileRoute } from "@tanstack/react-router"
import { languageSearchSchema } from "@/features/translations/locales"
import { LandingEntryPage } from "@/features/content/pages/landing-entry-page"

export const Route = createFileRoute("/_auth/content/landings/$id")({
  // docs/24 C6: `?lang=en` opens the English form
  validateSearch: languageSearchSchema,
  component: LandingEntryPage,
})
