import { createFileRoute } from "@tanstack/react-router"
import { languageSearchSchema } from "@/features/translations/locales"
import { BrandPage } from "@/features/brands/pages/brand-page"

export const Route = createFileRoute("/_auth/brands/$id")({
  // docs/24 C6: `?lang=en` opens the English form
  validateSearch: languageSearchSchema,
  component: BrandPage,
})
