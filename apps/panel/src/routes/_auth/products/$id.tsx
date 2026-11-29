import { createFileRoute } from "@tanstack/react-router"
import { languageSearchSchema } from "@/features/translations/locales"
import { ProductDetailPage } from "@/features/products/pages/product-detail-page"

export const Route = createFileRoute("/_auth/products/$id")({
  // docs/24 C6: `?lang=en` opens the English form
  validateSearch: languageSearchSchema,
  component: ProductDetailPage,
})
