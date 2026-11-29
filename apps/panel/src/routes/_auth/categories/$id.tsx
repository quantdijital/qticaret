import { createFileRoute } from "@tanstack/react-router"
import { languageSearchSchema } from "@/features/translations/locales"
import { CategoryPage } from "@/features/categories/pages/category-page"

export const Route = createFileRoute("/_auth/categories/$id")({
  // docs/24 C6: `?lang=en` opens the English form
  validateSearch: languageSearchSchema,
  component: CategoryPage,
})
