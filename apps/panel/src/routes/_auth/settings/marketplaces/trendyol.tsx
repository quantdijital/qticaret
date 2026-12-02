import { createFileRoute } from "@tanstack/react-router"
import { MarketplacePage } from "@/features/marketplaces/pages/marketplace-page"
import { marketplaceSearch } from "@/features/marketplaces/page-search"

export const Route = createFileRoute("/_auth/settings/marketplaces/trendyol")({
  validateSearch: marketplaceSearch,
  component: () => <MarketplacePage channel="trendyol" />,
})
